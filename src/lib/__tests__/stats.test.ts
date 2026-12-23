import { describe, it, expect } from "vitest";
import {
  boundedInterval95,
  mean,
  sampleSd,
  tCritical95,
  confidenceInterval95,
  susConfidenceInterval95,
  welchDifference95,
  proportionDifference95,
  geometricMean,
  logRatio95,
} from "../stats";

describe("basic statistics", () => {
  it("computes mean and sample sd", () => {
    expect(mean([2, 4, 6])).toBe(4);
    expect(sampleSd([2, 4, 6])).toBe(2);
  });

  it("t critical values match the standard table", () => {
    expect(tCritical95(1)).toBeCloseTo(12.706);
    expect(tCritical95(3)).toBeCloseTo(3.182);
    expect(tCritical95(30)).toBeCloseTo(2.042);
    expect(tCritical95(200)).toBeCloseTo(1.96);
  });

  it("has the rows for df 40, 60 and 120 of the standard table", () => {
    expect(tCritical95(40)).toBe(2.021);
    expect(tCritical95(60)).toBe(2.0);
    expect(tCritical95(120)).toBe(1.98);
  });

  it("between rows takes the nearest df at or below, the wider and conservative side", () => {
    expect(tCritical95(31)).toBe(2.042);
    expect(tCritical95(35)).toBe(2.042);
    expect(tCritical95(39)).toBe(2.042);
    expect(tCritical95(50)).toBe(2.021);
    expect(tCritical95(59)).toBe(2.021);
    expect(tCritical95(119)).toBe(2.0);
  });

  it("uses z = 1.96 only past the row for df 120", () => {
    expect(tCritical95(121)).toBe(1.96);
    expect(tCritical95(200)).toBe(1.96);
  });
});

describe("confidenceInterval95", () => {
  it("is null for fewer than two observations", () => {
    expect(confidenceInterval95([])).toBeNull();
    expect(confidenceInterval95([80])).toBeNull();
  });

  it("collapses to the mean when there is no variance", () => {
    const ci = confidenceInterval95([80, 80]);
    expect(ci).not.toBeNull();
    expect(ci!.mean).toBe(80);
    expect(ci!.margin).toBe(0);
    expect(ci!.low).toBe(80);
    expect(ci!.high).toBe(80);
  });

  it("matches a hand-computed interval for the study-1 SUS vector", () => {
    // scores 25, 40, 17.5, 30: mean 28.125, sd 9.437, t(3)=3.182
    const ci = confidenceInterval95([25, 40, 17.5, 30]);
    expect(ci!.n).toBe(4);
    expect(ci!.mean).toBeCloseTo(28.125);
    expect(ci!.sd).toBeCloseTo(9.4373, 3);
    expect(ci!.margin).toBeCloseTo(3.182 * (9.4373 / 2), 2);
    expect(ci!.low).toBeCloseTo(13.11, 1);
    expect(ci!.high).toBeCloseTo(43.14, 1);
  });
});

describe("susConfidenceInterval95", () => {
  it("clamps the interval to the 0–100 instrument bounds", () => {
    // two very low, spread scores: unclamped low would be negative
    const ci = susConfidenceInterval95([2.5, 30]);
    expect(ci!.low).toBe(0);
    expect(ci!.high).toBeLessThanOrEqual(100);
  });
});

describe("boundedInterval95", () => {
  it("stays inside the bounds it is given", () => {
    const ci = boundedInterval95([1, 5], 1, 5)!;
    expect([ci.low, ci.high]).toEqual([1, 5]);
    expect(ci.mean).toBe(3);
    expect(ci.n).toBe(2);
  });

  it("has nothing to say about one value", () => {
    expect(boundedInterval95([4], 1, 5)).toBeNull();
  });
});

describe("welchDifference95", () => {
  it("matches a hand-computed interval for equal group sizes", () => {
    const equal = welchDifference95([50, 60, 70, 55, 65], [70, 80, 75, 85, 90])!;
    expect(equal.change).toBe(20);
    expect(equal.low).toBeCloseTo(8.47, 2); // se 5, df 8, t 2.306
    expect(equal.high).toBeCloseTo(31.53, 2);
  });

  it("uses t, not z, with twenty values a side (df 38)", () => {
    const a = Array.from({ length: 20 }, (_, i) => i);
    const b = a.map((v) => v + 10);
    const d = welchDifference95(a, b)!;
    // Both variances 35, so se = √3.5 and df = 38, read at the row for df 30.
    const se = Math.sqrt(3.5);
    expect(d.change).toBe(10);
    expect(d.low).toBeCloseTo(10 - 2.042 * se, 9);
    expect(d.high).toBeCloseTo(10 + 2.042 * se, 9);
  });

  it("rounds a fractional df down for unequal groups", () => {
    const unequal = welchDifference95([40, 55, 62.5, 70], [67.5, 72.5, 80, 85, 87.5, 90])!;
    expect(unequal.change).toBeCloseTo(23.54, 2);
    expect(unequal.low).toBeCloseTo(3.12, 2); // df 4.92 rounds down to 4, t 2.776
    expect(unequal.high).toBeCloseTo(43.96, 2);
  });

  it("keeps a whole df that floating point lands just under", () => {
    // SEQ: means 11/3 and 14/3, both variances 28/3, se sqrt(56/9) = 2.494,
    // df exactly 4 (computes as 3.999999999999999), t 2.776, margin 6.925
    const whole = welchDifference95([1, 3, 7], [2, 4, 8])!;
    expect(whole.change).toBeCloseTo(1);
    expect(whole.low).toBeCloseTo(-5.925, 3);
    expect(whole.high).toBeCloseTo(7.925, 3);
  });

  it("is null when a side has fewer than two values", () => {
    expect(welchDifference95([80], [70, 75])).toBeNull();
  });

  it("gives a zero-width interval, not NaN, when neither side varies", () => {
    expect(welchDifference95([0, 0, 0], [0, 0])).toMatchObject({ change: 0, low: 0, high: 0 }); // no NaN
    expect(welchDifference95([2, 2], [0, 0, 0])).toMatchObject({ change: -2, low: -2, high: -2 });
  });

  it("gives exactly zero width for repeated values that floating point cannot hold exactly", () => {
    const flat = welchDifference95([0.1, 0.1, 0.1], [0.3, 0.3, 0.3])!;
    expect(flat.change).toBeCloseTo(0.2);
    expect(flat.low).toBe(flat.change);
    expect(flat.high).toBe(flat.change);
  });

  it("gives exactly no change for the same constant value on sides of different size", () => {
    // a raw NASA-TLX of 45.83 (mean of six subscales); a plain mean of 5 and of 7 copies differ by an ulp
    const tlx = (5 * 55) / 6;
    const same = welchDifference95(Array(5).fill(tlx), Array(7).fill(tlx))!;
    expect(same.change).toBe(0);
    expect(same.low).toBe(0);
    expect(same.high).toBe(0);
  });
});

describe("proportionDifference95", () => {
  it("matches the adjusted Wald interval", () => {
    const p = proportionDifference95(3, 5, 5, 5)!;
    expect(p.a).toBe(0.6); expect(p.b).toBe(1); expect(p.change).toBeCloseTo(0.4);
    expect(p.low).toBeCloseTo(-0.163, 3); expect(p.high).toBeCloseTo(0.735, 3);
    const q = proportionDifference95(2, 8, 7, 8)!;
    expect(q.low).toBeCloseTo(0.123, 3); expect(q.high).toBeCloseTo(0.877, 3);
  });

  it("gives an interval around zero when neither side succeeds", () => {
    const none = proportionDifference95(0, 4, 0, 4)!;
    expect(none.change).toBe(0); expect(none.low).toBeCloseTo(-0.422, 3); expect(none.high).toBeCloseTo(0.422, 3);
  });

  it("is null when a side has no results", () => {
    expect(proportionDifference95(0, 0, 3, 5)).toBeNull();
  });

  it("clamps the interval to [-1, 1]", () => {
    // adjusted 1/3 against 2/3: unclamped high is 1/3 + 1.96 · sqrt(4/27), about 1.09
    const c = proportionDifference95(0, 1, 1, 1)!;
    expect(c.high).toBe(1);
    expect(c.low).toBeGreaterThanOrEqual(-1);
    // the mirror: adjusted 2/3 against 1/3, unclamped low about -1.09
    expect(proportionDifference95(1, 1, 0, 1)!.low).toBe(-1);
  });
});

describe("geometricMean", () => {
  it("is the exponential of the mean log", () => {
    expect(geometricMean([10, 1000])).toBeCloseTo(100);
  });
});

describe("logRatio95", () => {
  it("matches a hand-computed ratio of geometric means", () => {
    const r = logRatio95([60, 90, 45, 120, 75], [40, 50, 35, 70, 45])!;
    expect(r.a).toBeCloseTo(73.79, 2); expect(r.b).toBeCloseTo(46.63, 2);
    expect(r.ratio).toBeCloseTo(0.632, 3); expect(r.low).toBeCloseTo(0.389, 3); expect(r.high).toBeCloseTo(1.026, 3);
  });

  it("is null when a value is not positive", () => {
    expect(logRatio95([60, 0, 45], [40, 50])).toBeNull();
  });

  it("gives exactly zero width when every time on each side is the same", () => {
    const flat = logRatio95([6, 6, 6], [60, 60, 60])!;
    expect(flat.ratio).toBeCloseTo(10);
    expect(flat.low).toBe(flat.ratio);
    expect(flat.high).toBe(flat.ratio);
  });

  it("gives a ratio of exactly 1 for the same constant time on sides of different size", () => {
    expect(logRatio95([3, 3], [3, 3, 3, 3, 3, 3])!.ratio).toBe(1);
  });
});
