// Shared axis/legend configuration for task-name charts.
// Every rotated-label bar chart previously reserved 80px for full-length
// task names and let the default bottom legend collide with them; these
// helpers truncate ticks (full name on hover) and move legends on top.

export function truncateLabel(value: string, max = 14): string {
  return value.length > max ? value.slice(0, max - 1) + "…" : value;
}

/** The words of a name in lines of about `max` letters. */
export function wrapLabel(value: string, max = 17): string[] {
  const lines: string[] = [];
  for (const word of value.split(/\s+/)) {
    const last = lines.length - 1;
    if (last >= 0 && `${lines[last]} ${word}`.length <= max) lines[last] += ` ${word}`;
    else lines.push(truncateLabel(word, max));
  }
  return lines;
}

interface TickProps {
  x?: number;
  y?: number;
  payload?: { value?: string | number };
}

// Custom tick: recharts ignores XAxis angle/textAnchor when a tick
// element is supplied, so the rotation lives here.
export function AngledTick({ x = 0, y = 0, payload }: TickProps) {
  const value = String(payload?.value ?? "");
  return (
    <g transform={`translate(${x},${y})`}>
      <text
        dy={4}
        textAnchor="end"
        transform="rotate(-30)"
        fill="var(--color-muted-foreground)"
        fontSize={11}
      >
        <title>{value}</title>
        {truncateLabel(value)}
      </text>
    </g>
  );
}

// Radar charts place angle-axis labels around the perimeter; keep them
// horizontal but truncated, with the full name on hover.
export function PolarTick({
  x = 0,
  y = 0,
  payload,
  textAnchor,
}: TickProps & { textAnchor?: "start" | "middle" | "end" | "inherit" }) {
  const value = String(payload?.value ?? "");
  return (
    <text
      x={x}
      y={y}
      dy={4}
      textAnchor={textAnchor ?? "middle"}
      fill="var(--color-muted-foreground)"
      fontSize={11}
    >
      <title>{value}</title>
      {truncateLabel(value, 12)}
    </text>
  );
}

export const TASK_AXIS_PROPS = {
  dataKey: "taskName",
  interval: 0,
  height: 60,
  tickMargin: 6,
  tick: <AngledTick />,
} as const;

// Task charts keep every tick; on narrow screens the chart scrolls
// horizontally instead of decimating labels (same convention as the
// app's tables). No visual change above the min width.
export function ChartScroll({ children }: { children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <div className="min-w-[440px]">{children}</div>
    </div>
  );
}

export const CHART_MARGIN = { top: 4, right: 16, bottom: 4, left: 0 };

// recharts writes the words in the colour of the series, too pale to read.
const legendText = (value: string) => (
  <span style={{ color: "var(--color-foreground)" }}>{value}</span>
);

/**
 * The name of a slice and its share, beside it. Part of the drawing rather
 * than a legend, because a downloaded figure holds only the drawing, and the
 * whole name, over as many lines as it needs, for the same reason.
 */
export function SliceLabel({
  x = 0,
  y = 0,
  textAnchor,
  name = "",
  percent = 0,
  value,
  show,
}: {
  x?: number;
  y?: number;
  textAnchor?: "start" | "middle" | "end" | "inherit";
  name?: string;
  percent?: number;
  value?: number;
  show: "percent" | "count";
}) {
  const lines = wrapLabel(name);
  return (
    <text
      x={x}
      // Around the end of its line, not hanging from it.
      y={y - ((lines.length - 1) * 15) / 2}
      textAnchor={textAnchor}
      fontSize={12}
      fill="var(--color-foreground)"
    >
      {lines.map((line, i) => (
        <tspan key={i} x={x} dy={i && 15}>
          {line}
        </tspan>
      ))}
      <tspan x={x} dy={15} fill="var(--color-muted-foreground)">
        {show === "percent" ? `${(percent * 100).toFixed(0)}%` : value}
      </tspan>
    </text>
  );
}

export const TOP_LEGEND_PROPS = {
  verticalAlign: "top",
  height: 28,
  wrapperStyle: { paddingBottom: 8 },
  formatter: legendText,
} as const;
