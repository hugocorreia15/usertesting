// Before and after, task by task: a dumbbell with a faint dot for Before and
// a strong one for After, one measure at a time because the units differ.
// It lies on its side, task names down the left, so more tasks make it
// taller, not wider, and it fits a phone without scrolling. The interval of
// each change is in the table beside it, which is also its table view.
// The key and the measure's name are drawn inside the chart's svg, so a
// downloaded figure says which dot is which and what the axis counts.

import { useMemo, type JSX } from "react";
import {
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  usePlotArea,
  XAxis,
  YAxis,
  type ScatterShapeProps,
  type TooltipContentProps,
  type YAxisTickContentProps,
} from "recharts";
import { ExportableChart } from "@/components/charts/exportable-chart";
import { CHART_MARGIN, truncateLabel } from "@/components/charts/chart-axis";
import { CHART_TOOLTIP_PROPS, COLORS } from "@/lib/chart-constants";
import {
  changeText,
  TASK_HEADING,
  valueText,
  type ComparisonRow,
  type TaskMeasure,
} from "@/lib/compare-versions";

export interface DumbbellDatum {
  /** The Before task's id: two tasks may share a name, never an id. */
  key: string;
  taskName: string;
  before: number;
  after: number;
}

/**
 * One datum per task row with a value on both sides, in the order of the
 * rows, named by its Before task. A row with no value on a side has nothing
 * to join, and a row that is not about a task (a questionnaire) has no place
 * here.
 */
export function dumbbellData(rows: readonly ComparisonRow[]): DumbbellDatum[] {
  return rows.flatMap((r) =>
    r.pair && r.before != null && r.after != null
      ? [
          {
            key: r.pair.before.id,
            taskName: r.pair.before.name,
            before: r.before,
            after: r.after,
          },
        ]
      : [],
  );
}

/** Completion runs over 0 to 100 % and ease over its scale; the others from 0 up. */
export function dumbbellDomain(
  measure: TaskMeasure,
): [number | "auto", number | "auto"] {
  switch (measure) {
    case "completion":
      return [0, 100];
    case "seq":
      return [1, 7];
    default:
      return [0, "auto"];
  }
}

const ROW_HEIGHT = 44;
/** The key, above the rows. */
const KEY_HEIGHT = 28;
/** The value axis below the rows: its ticks, then the measure's name. */
const AXIS_HEIGHT = 48;
/** The key above and the value axis below, with the chart's margins: 84 px. */
const FRAME_HEIGHT =
  CHART_MARGIN.top + KEY_HEIGHT + AXIS_HEIGHT + CHART_MARGIN.bottom;
const NAME_WIDTH = 120;
/** About as many letters as NAME_WIDTH holds at 11 px. */
const NAME_LETTERS = 18;
/**
 * Room after the end of the value axis, where its last label is centred:
 * half of "100%" or "1000s" at 16 px is under 23 px, in the page's font and
 * in the downloaded figure's. Less, and a PNG cuts the label off.
 */
const RIGHT_ROOM = 24;

const AXIS_UNIT: Partial<Record<TaskMeasure, string>> = {
  completion: "%",
  time: "s",
};

/** Ease is asked on whole points; the default ticks would fall on halves. */
const SEQ_TICKS = [1, 2, 3, 4, 5, 6, 7];

/**
 * A dot ringed in the colour of the card, inside a hit area of 24 px. The
 * hit area paints nothing, also in a downloaded figure opened elsewhere.
 */
function dot(colour: string) {
  return function Dot({ cx, cy }: ScatterShapeProps) {
    if (cx == null || cy == null) return <g />;
    return (
      <g>
        <circle cx={cx} cy={cy} r={12} fill="none" pointerEvents="all" />
        <circle
          cx={cx}
          cy={cy}
          r={5}
          fill={colour}
          stroke="var(--color-card)"
          strokeWidth={2}
        />
      </g>
    );
  };
}

const SERIES = [
  {
    side: "before",
    name: "Before",
    colour: COLORS.before,
    shape: dot(COLORS.before),
  },
  {
    side: "after",
    name: "After",
    colour: COLORS.after,
    shape: dot(COLORS.after),
  },
] as const;

/** Px from the middle of the key to each dot, and from a dot to its word. */
const KEY_DOT = 10;
const KEY_WORD = 11;

/**
 * Before and After, each beside a dot drawn as the chart draws it, centred
 * over the rows. The words face away from each other, "Before" ending at its
 * dot and "After" starting at its own, so neither needs its width measured.
 * It is part of the chart's svg, and so of a downloaded figure.
 */
function DumbbellKey() {
  const plot = usePlotArea();
  if (!plot) return null;
  const middle = plot.x + plot.width / 2;
  const y = plot.y - KEY_HEIGHT / 2;
  const [before, after] = SERIES;
  return (
    <g data-chart-key>
      <text
        x={middle - KEY_DOT - KEY_WORD}
        y={y}
        dy="0.35em"
        textAnchor="end"
        fill="var(--color-foreground)"
        fontSize={12}
      >
        {before.name}
      </text>
      <circle
        cx={middle - KEY_DOT}
        cy={y}
        r={5}
        fill={before.colour}
        stroke="var(--color-card)"
        strokeWidth={2}
      />
      <circle
        cx={middle + KEY_DOT}
        cy={y}
        r={5}
        fill={after.colour}
        stroke="var(--color-card)"
        strokeWidth={2}
      />
      <text
        x={middle + KEY_DOT + KEY_WORD}
        y={y}
        dy="0.35em"
        textAnchor="start"
        fill="var(--color-foreground)"
        fontSize={12}
      >
        {after.name}
      </text>
    </g>
  );
}

/**
 * What hovering a dot shows: the whole task name, each side's value, then
 * the change. Values lead and the names follow, because the reader already
 * knows which series and wants the number. A row with too few values to
 * tell has no change to show.
 */
export function DumbbellTooltip({ row }: { row: ComparisonRow }) {
  const change = changeText(row);
  return (
    <div
      style={{ ...CHART_TOOLTIP_PROPS.contentStyle, ...CHART_TOOLTIP_PROPS.itemStyle }}
      className="px-3 py-2 text-xs"
    >
      <p className="mb-1 max-w-56 font-medium">{row.pair?.before.name}</p>
      <ul className="space-y-0.5">
        {SERIES.map((s) => (
          <li key={s.side} className="flex items-center gap-2">
            <span
              data-key
              aria-hidden
              className="h-0.5 w-3 rounded-full"
              style={{ backgroundColor: s.colour }}
            />
            <span className="font-semibold tabular-nums">
              {valueText(row.measure, row[s.side])}
            </span>
            <span className="text-muted-foreground">{s.name}</span>
          </li>
        ))}
        {change && (
          <li className="flex items-center gap-2 pl-5">
            <span className="font-semibold tabular-nums">{change}</span>
            <span className="text-muted-foreground">Change</span>
          </li>
        )}
      </ul>
    </div>
  );
}

export function VersionDumbbell({
  rows,
  measure,
}: {
  rows: ComparisonRow[];
  measure: TaskMeasure;
}): JSX.Element {
  const data = useMemo(() => dumbbellData(rows), [rows]);
  const byKey = useMemo(
    () => new Map(rows.flatMap((r) => (r.pair ? [[r.pair.before.id, r]] : []))),
    [rows],
  );
  // Each series puts its own side in `x`, so the value axis reads one key.
  const series = useMemo(
    () =>
      SERIES.map((s) => ({
        ...s,
        data: data.map((d) => ({ ...d, x: d[s.side] })),
      })),
    [data],
  );

  if (data.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        No task has a value in both versions for this measure.
      </p>
    );
  }

  const names = new Map(data.map((d) => [d.key, d.taskName]));
  const taskTick = ({ x, y, payload }: YAxisTickContentProps) => {
    const name = names.get(String(payload.value)) ?? "";
    return (
      <text
        data-task
        x={x}
        y={y}
        dy={4}
        textAnchor="end"
        fill="var(--color-muted-foreground)"
        fontSize={11}
      >
        <title>{name}</title>
        {truncateLabel(name, NAME_LETTERS)}
      </text>
    );
  };

  const tooltip = ({ active, payload }: TooltipContentProps<number, string>) => {
    const datum = payload?.[0]?.payload as DumbbellDatum | undefined;
    const row = datum && byKey.get(datum.key);
    return active && row ? <DumbbellTooltip row={row} /> : null;
  };

  return (
    <ExportableChart filename={`compare-${measure}`}>
      <ResponsiveContainer
        width="100%"
        height={data.length * ROW_HEIGHT + FRAME_HEIGHT}
      >
        <ScatterChart
          margin={{
            ...CHART_MARGIN,
            top: CHART_MARGIN.top + KEY_HEIGHT,
            right: RIGHT_ROOM,
          }}
        >
          <CartesianGrid
            horizontal={false}
            strokeDasharray="3 3"
            stroke="var(--color-border)"
          />
          <XAxis
            type="number"
            dataKey="x"
            domain={dumbbellDomain(measure)}
            ticks={measure === "seq" ? SEQ_TICKS : undefined}
            unit={AXIS_UNIT[measure]}
            height={AXIS_HEIGHT}
            label={{
              value: TASK_HEADING[measure],
              position: "insideBottom",
              offset: 0,
              fill: "var(--color-muted-foreground)",
              fontSize: 12,
            }}
          />
          {/* A scatter chart counts this axis upward; reversed, the first
              row is at the top, as in the table. */}
          <YAxis
            type="category"
            dataKey="key"
            width={NAME_WIDTH}
            interval={0}
            reversed
            allowDuplicatedCategory={false}
            tick={taskTick}
          />
          {/* No cursor: in a scatter chart it is a crosshair through the
              other rows, and the hovered dots already show the row. */}
          <Tooltip {...CHART_TOOLTIP_PROPS} cursor={false} content={tooltip} />
          {/* In place of a Legend, which recharts draws in HTML outside the
              svg, where a downloaded figure would lose it. */}
          <DumbbellKey />
          {data.map((d) => (
            <ReferenceLine
              key={d.key}
              segment={[
                { x: d.before, y: d.key },
                { x: d.after, y: d.key },
              ]}
              stroke="var(--color-input)"
              strokeWidth={2}
            />
          ))}
          {series.map((s) => (
            <Scatter
              key={s.side}
              name={s.name}
              data={s.data}
              fill={s.colour}
              shape={s.shape}
              isAnimationActive={false}
            />
          ))}
        </ScatterChart>
      </ResponsiveContainer>
    </ExportableChart>
  );
}
