import { colour, CONTENT_WIDTH, HAIRLINE, INK, MUTED, PAGE, WHITE, type Pdf, type RGB } from "@/lib/pdf-theme";

// The charts of the report, in the cards and colours of the site's charts. The
// bars lie down, so that the name of a task has room to be read.

export interface Series {
  /** Its words in the legend; empty for a chart whose title says it all. */
  name: string;
  colour: RGB;
  /** Drawn as an outline, to be told from the series beside it also in grey. */
  outline?: boolean;
}
export interface BarChart {
  title: string;
  series: Series[];
  /** A row without values keeps its place beside the same task in another chart. */
  rows: { label: string; values: number[]; colour?: RGB; note?: string }[];
  /** The numbers under the bars, when the scale has ends of its own. */
  ticks?: number[];
}

const GAP = 6;
const HALF = (CONTENT_WIDTH - GAP) / 2;
const PAD = 4;
/** Above the bars: the title, and the legend when there is one. Below them: the axis. */
const TOP = 16;
const TOP_BARE = 11;
const BOTTOM = 8;
const TICK = { size: 6.5, colour: MUTED };
const LABEL = { size: 7 };
const TITLE = { size: 9.5, style: "bold" } as const;

/** Round numbers from 0 to at least `max`, whole ones when only those are counted. */
export function axisTicks(max: number, whole = false): number[] {
  const rough = Math.max(max / 4, whole ? 1 : 0);
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= rough * 0.999)!;
  const count = Math.ceil(max / step - 0.001);
  return Array.from({ length: count + 1 }, (_, i) => Math.round(i * step * 1000) / 1000);
}

/** A bar that starts flat on the axis and ends round, in one outline. */
function bar(pdf: Pdf, x: number, y: number, width: number, height: number, series: Series, fill: RGB) {
  const { doc } = pdf;
  const line = 0.3;
  // An outline is drawn around its edge, so the edge moves in by half of it.
  const inset = series.outline ? line / 2 : 0;
  const w = Math.max(0.6, width) - inset * 2;
  const h = height - inset * 2;
  const r = Math.min(0.9, w / 2, h / 2);
  const k = r * 0.55;
  doc.setFillColor(...(series.outline ? WHITE : fill));
  doc.setDrawColor(...fill);
  doc.setLineWidth(line);
  doc.lines(
    [[w - r, 0], [k, 0, r, r - k, r, r], [0, h - 2 * r], [0, k, k - r, r, -r, r], [r - w, 0]],
    x + inset, y + inset, [1, 1], series.outline ? "FD" : "F", true,
  );
}

function drawBars(pdf: Pdf, chart: BarChart, x: number, y: number, width: number, height: number, from: number, rowHeight: number, count: number) {
  const { doc } = pdf;
  const rows = chart.rows.slice(from, from + count);
  const values = chart.rows.flatMap((r) => r.values);
  const ticks = chart.ticks ?? axisTicks(Math.max(1, ...values), values.every(Number.isInteger));
  const max = ticks[ticks.length - 1];
  const wide = width > HALF;
  const labelWidth = wide ? 52 : 31;
  const left = x + PAD + labelWidth + 2;
  const axis = width - PAD * 2 - labelWidth - 2 - (wide ? 26 : 8);
  const top = y + (chart.series.some((s) => s.name) ? TOP : TOP_BARE);
  const bottom = top + rows.length * rowHeight;

  pdf.card(x, y, width, height);
  pdf.text(from > 0 ? `${chart.title} (continued)` : chart.title, x + PAD, y + 6.6, TITLE);

  doc.setDrawColor(...HAIRLINE);
  doc.setLineWidth(0.2);
  for (const tick of ticks) {
    const tx = left + (tick / max) * axis;
    doc.line(tx, top, tx, bottom);
    pdf.text(String(tick), tx, bottom + 3.6, { ...TICK, align: "center" });
  }

  const bars = chart.series.length;
  const thick = Math.min(3.4, (rowHeight - 1.4) / bars - (bars > 1 ? 0.4 : 0));
  rows.forEach((row, i) => {
    const middle = top + (i + 0.5) * rowHeight;
    const block = bars * thick + (bars - 1) * 0.5;
    const name = () => {
      const lines = pdf.clip(row.label, labelWidth, LABEL, rowHeight >= 6.2 ? 2 : 1);
      const step = 2.75;
      lines.forEach((line, l) =>
        pdf.text(line, x + PAD, middle + 0.85 + (l - (lines.length - 1) / 2) * step, LABEL),
      );
    };
    // The order the report has always written them in, which is how they are read out.
    if (wide) name();
    row.values.forEach((value, s) => {
      // Nothing to show in most charts, but a score of 0 is a score.
      if (value <= 0 && !row.note) return;
      const by = middle - block / 2 + s * (thick + 0.5);
      const length = (value / max) * axis;
      bar(pdf, left, by, length, thick, chart.series[s], row.colour ?? chart.series[s].colour);
      const number = String(Math.round(value * 10) / 10);
      pdf.text(number, left + length + 1.2, by + thick / 2 + 0.8, { size: 6.5 });
      if (row.note) {
        pdf.text(row.note, left + length + 2.4 + pdf.width(number, { size: 6.5 }), by + thick / 2 + 0.8, TICK);
      }
    });
    if (!wide) name();
  });

  let lx = x + PAD;
  for (const series of chart.series) {
    if (!series.name) continue;
    bar(pdf, lx, y + 9.7, 3.4, 2.4, series, series.colour);
    pdf.text(series.name, lx + 4.8, y + 11.8, { size: 7, colour: MUTED });
    lx += 4.8 + pdf.width(series.name, { size: 7 }) + 5;
  }
}

export interface Slice {
  label: string;
  value: number;
  colour: RGB;
}
export interface PieChart {
  title: string;
  slices: Slice[];
}

function drawPie(pdf: Pdf, { title, slices }: PieChart, x: number, y: number, width: number, height: number) {
  const { doc } = pdf;
  pdf.card(x, y, width, height);
  pdf.text(title, x + PAD, y + 6.6, TITLE);
  const total = slices.reduce((sum, s) => sum + s.value, 0);
  if (total === 0) return;

  const radius = Math.min(17, (height - 20) / 2);
  const cx = x + width / 2;
  const cy = y + 9 + (height - 10) / 2;
  let angle = -Math.PI / 2;
  const middles = slices.map(({ value, colour: fill }) => {
    const sweep = (value / total) * 2 * Math.PI;
    const steps = Math.max(2, Math.ceil(sweep / 0.05));
    const at = (i: number) => [cx + radius * Math.cos(angle + (sweep * i) / steps), cy + radius * Math.sin(angle + (sweep * i) / steps)];
    const points = [[cx, cy], ...Array.from({ length: steps + 1 }, (_, i) => at(i))];
    doc.setFillColor(...fill);
    doc.setDrawColor(...WHITE);
    doc.setLineWidth(0.5);
    doc.setLineJoin("round");
    const whole = slices.filter((s) => s.value > 0).length === 1;
    if (whole) doc.circle(cx, cy, radius, "F");
    else doc.lines(points.slice(1).map(([px, py], i) => [px - points[i][0], py - points[i][1]]), cx, cy, [1, 1], "FD", true);
    doc.setLineJoin("miter");
    const middle = angle + sweep / 2;
    angle += sweep;
    return middle;
  });

  // The names stand beside their slices, moved apart where they would meet.
  const names = slices.map((slice, i) => ({
    text: `${slice.label} (${Math.round((slice.value / total) * 100)}%)`,
    side: Math.cos(middles[i]) >= -0.001 ? 1 : -1,
    middle: middles[i],
    y: cy + (radius + 3) * Math.sin(middles[i]),
  }));
  for (const side of [1, -1]) {
    const column = names.filter((n) => n.side === side).sort((a, b) => a.y - b.y);
    column.forEach((n, i) => {
      if (i > 0) n.y = Math.max(n.y, column[i - 1].y + 4.2);
    });
    const over = Math.max(0, (column[column.length - 1]?.y ?? 0) - (y + height - 4));
    column.forEach((n) => (n.y -= over));
  }
  for (const n of names) {
    const edge = [cx + radius * Math.cos(n.middle), cy + radius * Math.sin(n.middle)];
    const end = cx + n.side * (radius + 4);
    doc.setDrawColor(...MUTED);
    doc.setLineWidth(0.2);
    doc.line(edge[0], edge[1], end, n.y);
    pdf.text(n.text, end + n.side * 1.2, n.y + 0.95, { size: 7.5, colour: INK, align: n.side > 0 ? "left" : "right" });
  }
}

/**
 * Charts of the same tasks in one row of cards, going on over as many pages as
 * the tasks need. A pie stands beside the last bars of its row.
 */
export function chartRow(pdf: Pdf, charts: (BarChart | PieChart)[], { full = false } = {}) {
  const barCharts = charts.filter((c): c is BarChart => "rows" in c);
  const width = full ? CONTENT_WIDTH : HALF;
  const pies = charts.length - barCharts.length;
  const total = Math.max(0, ...barCharts.map((c) => c.rows.length));
  const bars = Math.max(1, ...barCharts.map((c) => c.series.length));
  // Many tasks stand closer together.
  const rowHeight = total > 12 ? 6.2 : bars > 1 ? 9.2 : 7.4;
  const least = pies ? 50 : 0;
  const top = barCharts.some((c) => c.series.some((s) => s.name)) ? TOP : TOP_BARE;

  let from = 0;
  do {
    pdf.gap(5);
    pdf.room(Math.max(least, top + BOTTOM + rowHeight * Math.min(total - from, 4)));
    const fits = Math.max(1, Math.floor((PAGE.bottom - pdf.y - top - BOTTOM) / rowHeight));
    const count = Math.min(total - from, fits);
    const height = Math.max(least, top + BOTTOM + rowHeight * count);
    charts.forEach((chart, i) => {
      const x = PAGE.margin + i * (HALF + GAP);
      if (!("rows" in chart)) {
        if (from === 0) drawPie(pdf, chart, x, pdf.y, width, height > 80 ? 60 : height);
      } else if (from < chart.rows.length) {
        const own = Math.min(count, chart.rows.length - from);
        // Beside others of the same tasks the rows lie at one height.
        const stretch = barCharts.length === 1 ? (height - top - BOTTOM) / own : rowHeight;
        drawBars(pdf, chart, x, pdf.y, width, height, from, Math.min(stretch, 11), own);
      }
    });
    pdf.y += height;
    from += count;
  } while (from < total);
}

/** How much of a page the first row of charts takes, for the heading above it. */
export const FIRST_CHARTS = 5 + TOP + BOTTOM + 9.2 * 4;

/** When each error and hesitation of a task happened, on a line as long as the task. */
export function timeline(
  pdf: Pdf,
  tasks: { name: string; duration: number; events: { at: number; error: boolean }[] }[],
) {
  const { doc } = pdf;
  const x = PAGE.margin + 62;
  const width = CONTENT_WIDTH - 62 - 2;
  for (const { name, duration, events } of tasks) {
    pdf.room(9);
    const y = pdf.y + 3;
    pdf.clip(name, 58, { size: 7.5 }, 2).forEach((line, i, all) =>
      pdf.text(line, PAGE.margin, y + 0.9 + (i - (all.length - 1) / 2) * 2.9, { size: 7.5 }),
    );
    doc.setDrawColor(...colour("outcome-skipped"));
    doc.setLineWidth(0.4);
    doc.line(x, y, x + width, y);
    pdf.text("0s", x, y + 4.3, TICK);
    pdf.text(`${duration.toFixed(0)}s`, x + width, y + 4.3, { ...TICK, align: "right" });
    for (const { at, error } of events) {
      const ex = x + Math.min(1, Math.max(0, at / duration)) * width;
      if (error) {
        doc.setFillColor(...colour("mark-error"));
        doc.lines([[1.8, 1.8], [-1.8, 1.8], [-1.8, -1.8]], ex, y - 1.8, [1, 1], "F", true);
      } else {
        doc.setFillColor(...colour("mark-hesitation"));
        doc.circle(ex, y, 1.25, "F");
      }
    }
    pdf.y += 9;
  }
}
