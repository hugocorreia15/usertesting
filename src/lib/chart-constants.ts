// Colours are named, not written out, so a chart follows light and dark like
// the rest of the page. The figures people download are resolved to the light
// ones (chart-export.ts). Values live in index.css.

// success/partial/failure say what happened and must stay apart from the
// series below: several charts show both kinds at once.
export const COLORS = {
  success: "var(--color-outcome-success)",
  partial: "var(--color-outcome-partial)",
  failure: "var(--color-outcome-failure)",
  skipped: "var(--color-outcome-skipped)",
  pending: "var(--color-outcome-pending)",
  /** The same two colours as on the tape of a session. */
  error: "var(--color-mark-error)",
  hesitation: "var(--color-mark-hesitation)",
  primary: "var(--color-series-1)",
  secondary: "var(--color-series-2)",
  quaternary: "var(--color-series-3)",
  tertiary: "var(--color-series-4)",
  /** Two versions of a design: a faint shade for Before, a strong one for After. */
  before: "var(--color-version-before)",
  after: "var(--color-version-after)",
};

export const PIE_COLORS = [1, 2, 3, 4, 5, 6].map((n) => `var(--color-series-${n})`);

export const CHART_TOOLTIP_PROPS = {
  contentStyle: {
    backgroundColor: "var(--color-popover)",
    border: "1px solid var(--color-border)",
    borderRadius: "8px",
  },
  // Text in the colour of text: the series colours are for marks.
  itemStyle: { color: "var(--color-foreground)" },
  cursor: { fill: "var(--color-accent)", stroke: "var(--color-border)" },
  isAnimationActive: false,
};
