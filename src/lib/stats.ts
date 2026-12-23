// Small-sample statistics for questionnaire scores, following the
// t-interval recommendation for rating-scale means in Sauro & Lewis,
// "Quantifying the User Experience".

export function mean(values: number[]): number {
  return values.reduce((a, b) => a + b, 0) / values.length;
}

// Sample standard deviation (n − 1 denominator).
export function sampleSd(values: number[]): number {
  const m = mean(values);
  return Math.sqrt(
    values.reduce((s, v) => s + (v - m) ** 2, 0) / (values.length - 1),
  );
}

// Two-sided 95% critical values of Student's t by degrees of freedom.
const T_95: number[] = [
  12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228,
  2.201, 2.179, 2.16, 2.145, 2.131, 2.12, 2.11, 2.101, 2.093, 2.086,
  2.08, 2.074, 2.069, 2.064, 2.06, 2.056, 2.052, 2.048, 2.045, 2.042,
];

// The rows of the standard table past df 30. A df between two rows reads the
// row at or below it, whose t is larger: the wider, conservative interval.
const T_95_LARGE: [df: number, t: number][] = [
  [120, 1.98],
  [60, 2.0],
  [40, 2.021],
];

export function tCritical95(df: number): number {
  if (df < 1) return NaN;
  if (df <= T_95.length) return T_95[df - 1];
  // Past the last row, t is within 0.02 of z.
  if (df > 120) return 1.96;
  for (const [rowDf, t] of T_95_LARGE) if (df >= rowDf) return t;
  return T_95[T_95.length - 1];
}

export interface ConfidenceInterval {
  n: number;
  mean: number;
  sd: number;
  margin: number;
  low: number;
  high: number;
}

/**
 * Two-sided 95% confidence interval for the mean using the
 * t-distribution: mean ± t(0.975, n−1) · sd/√n.
 * Returns null for fewer than two observations (no interval exists).
 */
export function confidenceInterval95(
  values: number[],
): ConfidenceInterval | null {
  const n = values.length;
  if (n < 2) return null;
  const m = mean(values);
  const sd = sampleSd(values);
  const margin = tCritical95(n - 1) * (sd / Math.sqrt(n));
  return { n, mean: m, sd, margin, low: m - margin, high: m + margin };
}

/** The same interval, clamped to the bounds of the scale the values are on. */
export function boundedInterval95(
  values: number[],
  low: number,
  high: number,
): ConfidenceInterval | null {
  const ci = confidenceInterval95(values);
  if (!ci) return null;
  return {
    ...ci,
    low: Math.max(low, ci.low),
    high: Math.min(high, ci.high),
  };
}

// SUS-specific: interval clamped to the instrument's 0–100 bounds.
export function susConfidenceInterval95(
  scores: number[],
): ConfidenceInterval | null {
  return boundedInterval95(scores, 0, 100);
}

// True when every value is the same: a side with no spread. A plain mean
// of repeated values such as 0.1, 45.83 or a log is not always that value,
// and the error depends on how many there are, so a constant side takes
// its value as its mean and has a variance of exactly 0.
function isConstant(values: number[]): boolean {
  return values.every((v) => v === values[0]);
}

function sideMean(values: number[]): number {
  return isConstant(values) ? values[0] : mean(values);
}

// Sample variance (n − 1 denominator), exactly 0 for a constant side.
function sampleVariance(values: number[]): number {
  if (isConstant(values)) return 0;
  const m = mean(values);
  return values.reduce((s, v) => s + (v - m) ** 2, 0) / (values.length - 1);
}

/** The difference b − a between two independent groups, with its 95% interval. */
export interface DifferenceInterval {
  nA: number;
  nB: number;
  /** Means, or proportions from 0 to 1. */
  a: number;
  b: number;
  /** b − a. For proportions the observed difference; the interval is the adjusted one. */
  change: number;
  low: number;
  high: number;
}

/**
 * Two-sided 95% Welch interval for the difference of two means (b − a),
 * which does not assume equal variances. The Welch-Satterthwaite df is
 * rounded down before looking up t, the conservative side.
 * When neither side varies the interval has zero width and df is not
 * computed. Returns null when either side has fewer than two values.
 */
export function welchDifference95(
  a: number[],
  b: number[],
): DifferenceInterval | null {
  const nA = a.length;
  const nB = b.length;
  if (nA < 2 || nB < 2) return null;
  const meanA = sideMean(a);
  const meanB = sideMean(b);
  const change = meanB - meanA;
  const qA = sampleVariance(a) / nA;
  const qB = sampleVariance(b) / nB;
  const se = Math.sqrt(qA + qB);
  let margin = 0;
  if (se !== 0) {
    const df = (qA + qB) ** 2 / (qA ** 2 / (nA - 1) + qB ** 2 / (nB - 1));
    // + 1e-9: a whole df that float error lands just under keeps its step
    margin = tCritical95(Math.floor(df + 1e-9)) * se;
  }
  return {
    nA,
    nB,
    a: meanA,
    b: meanB,
    change,
    low: change - margin,
    high: change + margin,
  };
}

/**
 * Two-sided 95% adjusted Wald (Agresti and Caffo) interval for the
 * difference of two proportions, xB/nB − xA/nA: one success and one
 * failure are added to each side, p̃ = (x + 1)/(n + 2), and the interval
 * is (p̃B − p̃A) ± 1.96 · se, clamped to [−1, 1]. `a`, `b` and `change`
 * are the observed proportions. Returns null when either side is empty.
 */
export function proportionDifference95(
  xA: number,
  nA: number,
  xB: number,
  nB: number,
): DifferenceInterval | null {
  if (nA < 1 || nB < 1) return null;
  const a = xA / nA;
  const b = xB / nB;
  const adjA = (xA + 1) / (nA + 2);
  const adjB = (xB + 1) / (nB + 2);
  const se = Math.sqrt(
    (adjA * (1 - adjA)) / (nA + 2) + (adjB * (1 - adjB)) / (nB + 2),
  );
  const centre = adjB - adjA;
  const margin = 1.96 * se;
  return {
    nA,
    nB,
    a,
    b,
    change: b - a,
    low: Math.max(-1, centre - margin),
    high: Math.min(1, centre + margin),
  };
}

/** Geometric mean, the exponential of the mean log. Values must be positive. */
export function geometricMean(values: number[]): number {
  return Math.exp(mean(values.map(Math.log)));
}

/** The ratio b/a of two geometric means, with its 95% interval. */
export interface RatioInterval {
  nA: number;
  nB: number;
  /** Geometric means. */
  a: number;
  b: number;
  ratio: number;
  low: number;
  high: number;
}

/**
 * Two-sided 95% interval for the ratio of geometric means b/a, for
 * skewed values such as times: a Welch interval on the logs,
 * exponentiated. Returns null when either side has fewer than two
 * values or any value is not positive.
 */
export function logRatio95(a: number[], b: number[]): RatioInterval | null {
  if (a.some((v) => v <= 0) || b.some((v) => v <= 0)) return null;
  const logs = welchDifference95(a.map(Math.log), b.map(Math.log));
  if (!logs) return null;
  return {
    nA: logs.nA,
    nB: logs.nB,
    a: Math.exp(logs.a),
    b: Math.exp(logs.b),
    ratio: Math.exp(logs.change),
    low: Math.exp(logs.low),
    high: Math.exp(logs.high),
  };
}
