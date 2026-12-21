import { describe, it, expect } from "vitest";
import {
  compareTask,
  FEW_PER_SIDE,
  matchTasks,
  MEASURES,
  MIN_PER_SIDE,
  readInterval,
  taskNameKey,
  type ComparableResult,
  type ComparableSession,
  type ComparableTask,
  type ComparisonRow,
  type TaskMatch,
  type TaskPair,
} from "../compare-versions";
import { geometricMean } from "../stats";
import { computeAnalytics } from "@/hooks/use-analytics";
import type { TemplateWithRelations, TestSessionWithRelations } from "@/types";

// Invented transit ticket app, v1 (Before) and v2 (After). The two sides use
// different sort_order values on purpose, so a match by position would fail.
function task(
  id: string,
  name: string,
  sort_order: number,
  is_practice = false,
): ComparableTask {
  return { id, name, sort_order, is_practice };
}

/** The match as ids, so a failure shows which task went where. */
function ids(m: TaskMatch) {
  return {
    pairs: m.pairs.map((p) => [p.before.id, p.after.id, p.by]),
    onlyBefore: m.onlyBefore.map((t) => t.id),
    onlyAfter: m.onlyAfter.map((t) => t.id),
  };
}

describe("taskNameKey", () => {
  it("ignores case, repeated spaces and the spaces at the ends", () => {
    expect(taskNameKey("  Buy a  Single ticket ")).toBe(
      taskNameKey("buy a single ticket"),
    );
  });

  it("ignores accents", () => {
    expect(taskNameKey("Café menu")).toBe(taskNameKey("Cafe menu"));
  });

  it("keeps different names apart", () => {
    expect(taskNameKey("Buy a single ticket")).not.toBe(
      taskNameKey("Add a monthly pass"),
    );
  });
});

describe("matchTasks", () => {
  it("pairs every task by name when both versions use the same names", () => {
    const before = [
      task("b-buy", "Buy a single ticket", 1),
      task("b-pass", "Add a monthly pass", 2),
      task("b-dep", "Read the next departures", 3),
      task("b-refund", "Ask for a refund", 4),
    ];
    const after = [
      task("a-buy", "Buy a single ticket", 10),
      task("a-pass", "Add a monthly pass", 20),
      task("a-dep", "Read the next departures", 30),
      task("a-refund", "Ask for a refund", 40),
    ];
    expect(ids(matchTasks(before, after))).toEqual({
      pairs: [
        ["b-buy", "a-buy", "name"],
        ["b-pass", "a-pass", "name"],
        ["b-dep", "a-dep", "name"],
        ["b-refund", "a-refund", "name"],
      ],
      onlyBefore: [],
      onlyAfter: [],
    });
  });

  it("pairs names that differ only in case, spacing or accents", () => {
    const before = [task("b-buy", "Buy a single ticket", 1)];
    const after = [task("a-buy", "  buy a  SINGLE tícket ", 1)];
    expect(ids(matchTasks(before, after)).pairs).toEqual([
      ["b-buy", "a-buy", "name"],
    ]);
  });

  it("leaves practice tasks out of every list, on either side", () => {
    const before = [
      task("b-warm", "Open the app", 0, true),
      task("b-buy", "Buy a single ticket", 1),
      task("b-refund", "Ask for a refund", 2),
    ];
    const after = [
      task("a-warm", "Open the app", 0, true),
      task("a-buy", "Buy a single ticket", 1),
      // Same name as a measured Before task, but a practice task here.
      task("a-refund", "Ask for a refund", 2, true),
    ];
    expect(ids(matchTasks(before, after))).toEqual({
      pairs: [["b-buy", "a-buy", "name"]],
      onlyBefore: ["b-refund"],
      onlyAfter: [],
    });
  });

  describe("a task renamed or added in After", () => {
    // Before [A, B, C], After [A, X, C]
    const before = [
      task("b-buy", "Buy a single ticket", 1),
      task("b-pass", "Add a monthly pass", 2),
      task("b-dep", "Read the next departures", 3),
    ];
    const after = [
      task("a-buy", "Buy a single ticket", 11),
      task("a-check", "Check the timetable", 12),
      task("a-dep", "Read the next departures", 13),
    ];

    it("lists the renamed task on each side and never pairs by position", () => {
      expect(ids(matchTasks(before, after))).toEqual({
        pairs: [
          ["b-buy", "a-buy", "name"],
          ["b-dep", "a-dep", "name"],
        ],
        onlyBefore: ["b-pass"],
        onlyAfter: ["a-check"],
      });
    });

    it("pairs a task by hand", () => {
      expect(
        ids(matchTasks(before, after, [["b-pass", "a-check"]])),
      ).toEqual({
        pairs: [
          ["b-buy", "a-buy", "name"],
          ["b-pass", "a-check", "hand"],
          ["b-dep", "a-dep", "name"],
        ],
        onlyBefore: [],
        onlyAfter: [],
      });
    });

    it("keeps the pairs after a task inserted in the middle", () => {
      // Before [A, B], After [A, N, B]
      const shortBefore = [before[0], before[1]];
      const insertedAfter = [
        task("a-buy", "Buy a single ticket", 1),
        task("a-new", "Share a ticket", 2),
        task("a-pass", "Add a monthly pass", 3),
      ];
      expect(ids(matchTasks(shortBefore, insertedAfter))).toEqual({
        pairs: [
          ["b-buy", "a-buy", "name"],
          ["b-pass", "a-pass", "name"],
        ],
        onlyBefore: [],
        onlyAfter: ["a-new"],
      });
    });
  });

  it("lets a pair by hand win over a name", () => {
    // Before [A, B], After [A2 named "A", B2 named "B"], A paired by hand with B2
    const before = [
      task("b-buy", "Buy a single ticket", 1),
      task("b-pass", "Add a monthly pass", 2),
    ];
    const after = [
      task("a-buy", "Buy a single ticket", 1),
      task("a-pass", "Add a monthly pass", 2),
    ];
    expect(ids(matchTasks(before, after, [["b-buy", "a-pass"]]))).toEqual({
      pairs: [["b-buy", "a-pass", "hand"]],
      onlyBefore: ["b-pass"],
      onlyAfter: ["a-buy"],
    });
  });

  describe("stale pairs by hand are ignored", () => {
    const before = [
      task("b-warm", "Open the app", 0, true),
      task("b-buy", "Buy a single ticket", 1),
      task("b-pass", "Add a monthly pass", 2),
      task("b-dep", "Read the next departures", 3),
    ];
    const after = [
      task("a-warm", "Open the app", 0, true),
      task("a-buy", "Buy a single ticket", 1),
      task("a-check", "Check the timetable", 2),
      task("a-dep", "Read the next departures", 3),
    ];
    const plain = {
      pairs: [
        ["b-buy", "a-buy", "name"],
        ["b-dep", "a-dep", "name"],
      ],
      onlyBefore: ["b-pass"],
      onlyAfter: ["a-check"],
    };

    it("an id in neither template", () => {
      expect(ids(matchTasks(before, after, [["gone", "a-check"]]))).toEqual(
        plain,
      );
      expect(ids(matchTasks(before, after, [["b-pass", "gone"]]))).toEqual(
        plain,
      );
    });

    it("ids given the wrong way round", () => {
      expect(ids(matchTasks(before, after, [["a-check", "b-pass"]]))).toEqual(
        plain,
      );
    });

    it("a practice task", () => {
      expect(ids(matchTasks(before, after, [["b-warm", "a-check"]]))).toEqual(
        plain,
      );
      expect(ids(matchTasks(before, after, [["b-pass", "a-warm"]]))).toEqual(
        plain,
      );
    });

    it("a Before task already used in an earlier pair", () => {
      expect(
        ids(
          matchTasks(before, after, [
            ["b-pass", "a-check"],
            ["b-pass", "a-dep"],
          ]),
        ),
      ).toEqual({
        pairs: [
          ["b-buy", "a-buy", "name"],
          ["b-pass", "a-check", "hand"],
          ["b-dep", "a-dep", "name"],
        ],
        onlyBefore: [],
        onlyAfter: [],
      });
    });

    it("an After task already used in an earlier pair", () => {
      expect(
        ids(
          matchTasks(before, after, [
            ["b-pass", "a-check"],
            ["b-buy", "a-check"],
          ]),
        ),
      ).toEqual({
        pairs: [
          ["b-buy", "a-buy", "name"],
          ["b-pass", "a-check", "hand"],
          ["b-dep", "a-dep", "name"],
        ],
        onlyBefore: [],
        onlyAfter: [],
      });
    });
  });

  describe("tasks with the same name", () => {
    it("pair first with first and second with second, by sort_order", () => {
      // Before given out of order, After in order: pairing by array index
      // would give b-pay2 with a-pay1.
      const before = [task("b-pay2", "Pay", 6), task("b-pay1", "Pay", 2)];
      const after = [task("a-pay1", "Pay", 3), task("a-pay2", "pay", 8)];
      expect(ids(matchTasks(before, after)).pairs).toEqual([
        ["b-pay1", "a-pay1", "name"],
        ["b-pay2", "a-pay2", "name"],
      ]);
    });

    it("leave the extra one unpaired", () => {
      const before = [task("b-pay1", "Pay", 1), task("b-pay2", "Pay", 2)];
      const after = [task("a-pay1", "Pay", 5)];
      expect(ids(matchTasks(before, after))).toEqual({
        pairs: [["b-pay1", "a-pay1", "name"]],
        onlyBefore: ["b-pay2"],
        onlyAfter: [],
      });
    });
  });

  it("orders pairs and onlyBefore by Before's sort_order, onlyAfter by After's", () => {
    const before = [
      task("b-dep", "Read the next departures", 3),
      task("b-refund", "Ask for a refund", 5),
      task("b-buy", "Buy a single ticket", 1),
      task("b-old", "Print a receipt", 4),
      task("b-pass", "Add a monthly pass", 2),
    ];
    const after = [
      task("a-share", "Share a ticket", 9),
      task("a-dep", "Read the next departures", 1),
      task("a-check", "Check the timetable", 5),
      task("a-buy", "Buy a single ticket", 7),
      task("a-topup", "Top up the card", 2),
    ];
    expect(ids(matchTasks(before, after, [["b-pass", "a-check"]]))).toEqual({
      pairs: [
        ["b-buy", "a-buy", "name"],
        ["b-pass", "a-check", "hand"],
        ["b-dep", "a-dep", "name"],
      ],
      onlyBefore: ["b-old", "b-refund"],
      onlyAfter: ["a-topup", "a-share"],
    });
  });

  it("does not reorder the arrays it is given", () => {
    const before = [
      task("b-pass", "Add a monthly pass", 2),
      task("b-buy", "Buy a single ticket", 1),
    ];
    const after = [
      task("a-pass", "Add a monthly pass", 2),
      task("a-buy", "Buy a single ticket", 1),
    ];
    matchTasks(before, after);
    expect(before.map((t) => t.id)).toEqual(["b-pass", "b-buy"]);
    expect(after.map((t) => t.id)).toEqual(["a-pass", "a-buy"]);
  });
});

// ---------------------------------------------------------------------------
// One row per task and measure. Invented transit ticket app again: the task
// "Buy a single ticket" has a different id in each version.

const BUY_BEFORE = task("b-buy", "Buy a single ticket", 1);
const BUY_AFTER = task("a-buy", "Buy a single ticket", 1);
const PAIR: TaskPair = { before: BUY_BEFORE, after: BUY_AFTER, by: "name" };

/** A result of a run task: a success with nothing else measured. */
function result(
  task_id: string,
  fields: Partial<ComparableResult> = {},
): ComparableResult {
  return {
    task_id,
    completion_status: "success",
    time_seconds: null,
    action_count: null,
    error_count: 0,
    seq_rating: null,
    ...fields,
  };
}

/** One session per entry, each holding that task's one result. */
function sessionsOf(
  task_id: string,
  results: Partial<ComparableResult>[],
): ComparableSession[] {
  return results.map((fields, i) => ({
    id: `${task_id}-s${i}`,
    participant_id: `${task_id}-p${i}`,
    task_results: [result(task_id, fields)],
    sus_answers: [],
    instrument_answers: [],
  }));
}

const before = (results: Partial<ComparableResult>[]) =>
  sessionsOf(BUY_BEFORE.id, results);
const after = (results: Partial<ComparableResult>[]) =>
  sessionsOf(BUY_AFTER.id, results);

const statuses = (...s: ComparableResult["completion_status"][]) =>
  s.map((completion_status) => ({ completion_status }));
const times = (...t: ComparableResult["time_seconds"][]) =>
  t.map((time_seconds) => ({ time_seconds }));
const errors = (...e: number[]) => e.map((error_count) => ({ error_count }));
const ratings = (...r: (number | null)[]) =>
  r.map((seq_rating) => ({ seq_rating }));

function expectNoNaN(row: ComparisonRow) {
  for (const key of [
    "nBefore",
    "nAfter",
    "before",
    "after",
    "change",
    "low",
    "high",
  ] as const) {
    expect(Number.isNaN(row[key]), key).toBe(false);
  }
}

/**
 * The same sessions in the shape `computeAnalytics` reads, so a test can ask
 * both functions about one fixture. Only Before's task is in the template.
 */
function analyticsOf(sessions: ComparableSession[]) {
  const templateTask = {
    id: BUY_BEFORE.id,
    name: BUY_BEFORE.name,
    sort_order: BUY_BEFORE.sort_order,
    is_practice: false,
    optimal_time_seconds: null,
    optimal_actions: null,
  };
  const template = {
    template_tasks: [templateTask],
    template_error_types: [],
    template_questions: [],
  } as unknown as TemplateWithRelations;
  const rows = sessions.map((s) => ({
    ...s,
    task_results: s.task_results.map((r) => ({
      ...r,
      error_logs: [],
      hesitation_logs: [],
      template_tasks: templateTask,
    })),
  })) as unknown as TestSessionWithRelations[];
  return computeAnalytics(template, rows);
}

describe("the limits of a side", () => {
  it("are two values for an interval and five sessions before a notice", () => {
    expect(MIN_PER_SIDE).toBe(2);
    expect(FEW_PER_SIDE).toBe(5);
  });
});

describe("MEASURES", () => {
  it("names each measure, its direction, method and unit", () => {
    const welch = "Welch t interval";
    expect(MEASURES).toEqual({
      completion: {
        label: "Completion",
        betterWhen: "higher",
        method: "Adjusted Wald interval",
        unit: "%",
      },
      time: {
        label: "Typical time",
        betterWhen: "lower",
        method: "Welch t interval on log times",
        unit: "s",
      },
      errors: {
        label: "Errors",
        betterWhen: "lower",
        method: welch,
        unit: "per participant",
      },
      actions: {
        label: "Actions",
        betterWhen: "lower",
        method: welch,
        unit: "per participant",
      },
      seq: {
        label: "Ease (SEQ)",
        betterWhen: "higher",
        method: welch,
        unit: "1 to 7",
      },
      sus: {
        label: "SUS",
        betterWhen: "higher",
        method: welch,
        unit: "0 to 100",
      },
      tlx: {
        label: "NASA-TLX",
        betterWhen: "lower",
        method: welch,
        unit: "0 to 100",
      },
      ueq_pragmatic: {
        label: "UEQ-S pragmatic quality",
        betterWhen: "higher",
        method: welch,
        unit: "\u22123 to +3",
      },
      ueq_hedonic: {
        label: "UEQ-S hedonic quality",
        betterWhen: "higher",
        method: welch,
        unit: "\u22123 to +3",
      },
      ueq_overall: {
        label: "UEQ-S overall",
        betterWhen: "higher",
        method: welch,
        unit: "\u22123 to +3",
      },
    });
  });
});

describe("readInterval", () => {
  it("reads an interval above zero by the direction of the measure", () => {
    expect(readInterval(5, 10, "higher")).toBe("better");
    expect(readInterval(5, 10, "lower")).toBe("worse");
  });

  it("reads an interval below zero by the direction of the measure", () => {
    expect(readInterval(-10, -2, "lower")).toBe("better");
    expect(readInterval(-10, -2, "higher")).toBe("worse");
  });

  it("reads an interval that includes zero as no clear difference", () => {
    expect(readInterval(-3, 4, "higher")).toBe("unclear");
  });

  it("counts a zero at either end as included", () => {
    expect(readInterval(0, 5, "higher")).toBe("unclear");
    expect(readInterval(-5, 0, "lower")).toBe("unclear");
  });
});

describe("compareTask", () => {
  describe("completion", () => {
    // Before: 2 successes of 5 results with a status; the null was never run.
    const b = before(
      statuses("success", "success", "failure", "partial", "skipped", null),
    );
    const a = after(
      statuses("success", "success", "success", "success", "failure"),
    );

    it("is successes over results with any status, in percent and points", () => {
      const row = compareTask(PAIR, b, a, "completion");
      expect(row.measure).toBe("completion");
      expect(row.pair).toBe(PAIR);
      expect(row.nBefore).toBe(5);
      expect(row.nAfter).toBe(5);
      expect(row.before).toBeCloseTo(40, 9);
      expect(row.after).toBeCloseTo(80, 9);
      expect(row.change).toBeCloseTo(40, 9);
      expect(row.low).toBeCloseTo(-21.1, 1);
      expect(row.high).toBeCloseTo(78.2, 1);
      expect(row.reading).toBe("unclear");
      expect(row.sides).toBeUndefined();
    });

    it("needs two results on a side even though the interval exists for one", () => {
      const row = compareTask(
        PAIR,
        before(statuses("success")),
        a,
        "completion",
      );
      expect(row).toMatchObject({
        nBefore: 1,
        before: 100,
        change: null,
        low: null,
        high: null,
        reading: "too_few",
      });
      expect(row.after).toBeCloseTo(80, 9);
    });
  });

  describe("time", () => {
    it("compares typical times, leaving out a zero and a skipped task", () => {
      const row = compareTask(
        PAIR,
        before([
          ...times(60, 90, 45, 120, 75, 0),
          { time_seconds: 30, completion_status: "skipped" },
        ]),
        after(times(40, 50, 35, 70, 45)),
        "time",
      );
      expect(row.nBefore).toBe(5);
      expect(row.nAfter).toBe(5);
      expect(row.before).toBeCloseTo(73.8, 1);
      expect(row.after).toBeCloseTo(46.6, 1);
      expect(row.change).toBeCloseTo(-36.8, 1);
      expect(row.low).toBeCloseTo(-61.1, 1);
      expect(row.high).toBeCloseTo(2.6, 1);
      expect(row.reading).toBe("unclear");
    });

    it("reads a clearly shorter time as better", () => {
      const row = compareTask(
        PAIR,
        before(times(100, 110, 120, 105, 115)),
        after(times(50, 55, 60, 52, 58)),
        "time",
      );
      expect(row.change).toBeCloseTo(-50.0, 1);
      expect(row.low).toBeCloseTo(-55.2, 1);
      expect(row.high).toBeCloseTo(-44.2, 1);
      expect(row.reading).toBe("better");
    });

    it("reads times given as text, as the database may return them", () => {
      const row = compareTask(
        PAIR,
        before(times("100", "110", "120", "105", "115")),
        after(times("50", "55", "60", "52", "58")),
        "time",
      );
      expect(row.nBefore).toBe(5);
      expect(row.change).toBeCloseTo(-50.0, 1);
    });

    it("counts the same results as the Analytics page", () => {
      // Measured: 60 + 90 + 45 + 120 + 75 = 390. Left out: a clock never
      // started, a task never timed and a skipped task with a time.
      const b = before([
        ...times(60, 90, 45, 120, 75, 0, null),
        { time_seconds: 30, completion_status: "skipped" },
      ]);
      const row = compareTask(PAIR, b, after(times(40, 50)), "time");
      const analytics = analyticsOf(b);
      expect(row.nBefore).toBe(5);
      expect(analytics.timeEfficiency[0].avgTime).toBe(390 / row.nBefore);
      expect(row.before).toBeCloseTo(geometricMean([60, 90, 45, 120, 75]), 9);
    });
  });

  describe("errors", () => {
    it("compares the mean errors of the results that ran", () => {
      const row = compareTask(
        PAIR,
        before([
          ...errors(2, 3, 1, 2, 2),
          // Not counted: a skipped task and one never run.
          { error_count: 6, completion_status: "skipped" },
          { error_count: 0, completion_status: null },
        ]),
        after(errors(0, 1, 0, 0, 1)),
        "errors",
      );
      expect(row.nBefore).toBe(5);
      expect(row.nAfter).toBe(5);
      expect(row.before).toBeCloseTo(2, 9);
      expect(row.after).toBeCloseTo(0.4, 9);
      expect(row.change).toBeCloseTo(-1.6, 9);
      expect(row.low).toBeCloseTo(-2.546, 3);
      expect(row.high).toBeCloseTo(-0.654, 3);
      expect(row.reading).toBe("better");
    });

    it("counts failures and partial successes", () => {
      const row = compareTask(
        PAIR,
        before([
          { error_count: 2, completion_status: "failure" },
          { error_count: 4, completion_status: "partial" },
        ]),
        after(errors(0, 0)),
        "errors",
      );
      expect(row.nBefore).toBe(2);
      expect(row.before).toBe(3);
    });
  });

  describe("actions", () => {
    it("leaves out a result without a count, as the Analytics page does", () => {
      // Counted: 4, 6, 5, 7 and the skipped task's 9, a mean of 6.2.
      const b = before([
        ...[4, 6, 5, 7, null].map((action_count) => ({ action_count })),
        { action_count: 9, completion_status: "skipped" },
      ]);
      const row = compareTask(
        PAIR,
        b,
        after([3, 4].map((action_count) => ({ action_count }))),
        "actions",
      );
      expect(row.nBefore).toBe(5);
      expect(row.before).toBeCloseTo(
        analyticsOf(b).timeEfficiency[0].avgActions,
        9,
      );
      expect(row.before).toBeCloseTo(6.2, 9);
    });

    it("reads fewer actions as better", () => {
      const row = compareTask(
        PAIR,
        before([8, 9, 8, 9].map((action_count) => ({ action_count }))),
        after([4, 5, 4, 5].map((action_count) => ({ action_count }))),
        "actions",
      );
      expect(row.change).toBeCloseTo(-4, 9);
      expect(row.reading).toBe("better");
    });
  });

  describe("ease (SEQ)", () => {
    // Means 3.5 and 6.5, each variance 1/3: df 6, t 2.447, margin 0.999.
    const low = before(ratings(3, 4, 3, 4, null));
    const high = after(ratings(6, 7, 6, 7, null));

    it("counts only the ratings given and reads higher as better", () => {
      const row = compareTask(PAIR, low, high, "seq");
      expect(row.nBefore).toBe(4);
      expect(row.nAfter).toBe(4);
      expect(row.change).toBeCloseTo(3, 9);
      expect(row.low).toBeCloseTo(2.001, 3);
      expect(row.high).toBeCloseTo(3.999, 3);
      expect(row.reading).toBe("better");
    });

    it("reads a lower ease as worse", () => {
      const swapped: TaskPair = {
        before: BUY_AFTER,
        after: BUY_BEFORE,
        by: "name",
      };
      expect(compareTask(swapped, high, low, "seq").reading).toBe("worse");
    });
  });

  describe("one value on a side", () => {
    it("gives too few to tell and no change, but keeps the side's value", () => {
      const row = compareTask(
        PAIR,
        before(errors(2)),
        after(errors(0, 1, 0)),
        "errors",
      );
      expect(row).toMatchObject({
        nBefore: 1,
        nAfter: 3,
        before: 2,
        change: null,
        low: null,
        high: null,
        reading: "too_few",
      });
      expect(row.after).toBeCloseTo(1 / 3, 9);
    });

    it("keeps a single time as the typical time", () => {
      const row = compareTask(
        PAIR,
        before(times(60)),
        after(times(40, 50)),
        "time",
      );
      expect(row.reading).toBe("too_few");
      expect(row.before).toBeCloseTo(60, 9);
      expect(row.after).toBeCloseTo(geometricMean([40, 50]), 9);
      expect(row.change).toBeNull();
    });

    it("has no value at all for a side without one", () => {
      const row = compareTask(
        PAIR,
        before(times(0, null)),
        after(times(40, 50)),
        "time",
      );
      expect(row).toMatchObject({
        nBefore: 0,
        before: null,
        change: null,
        low: null,
        high: null,
        reading: "too_few",
      });
      expectNoNaN(row);
    });
  });

  describe("no spread on either side", () => {
    it("every error count 0 reads no clear difference, with no interval", () => {
      const row = compareTask(
        PAIR,
        before(errors(0, 0, 0, 0, 0)),
        after(errors(0, 0, 0, 0, 0)),
        "errors",
      );
      expect(row).toMatchObject({
        nBefore: 5,
        nAfter: 5,
        before: 0,
        after: 0,
        change: 0,
        low: null,
        high: null,
        reading: "unclear",
      });
      expectNoNaN(row);
    });

    it("errors 1, 1 against 0, 0 read too few to tell, not better", () => {
      const row = compareTask(
        PAIR,
        before(errors(1, 1)),
        after(errors(0, 0)),
        "errors",
      );
      expect(row).toMatchObject({
        before: 1,
        after: 0,
        change: -1,
        low: null,
        high: null,
        reading: "too_few",
      });
      expectNoNaN(row);
    });

    it("times 60, 60 against 30, 30 read too few to tell, not better", () => {
      const row = compareTask(
        PAIR,
        before(times(60, 60)),
        after(times(30, 30)),
        "time",
      );
      expect(row.before).toBeCloseTo(60, 9);
      expect(row.after).toBeCloseTo(30, 9);
      expect(row.change).toBeCloseTo(-50, 9);
      expect(row.low).toBeNull();
      expect(row.high).toBeNull();
      expect(row.reading).toBe("too_few");
    });

    it("times 60, 60 against 60, 60 read no clear difference", () => {
      const row = compareTask(
        PAIR,
        before(times(60, 60)),
        after(times(60, 60)),
        "time",
      );
      expect(row.change).toBe(0);
      expect(row.low).toBeNull();
      expect(row.high).toBeNull();
      expect(row.reading).toBe("unclear");
    });
  });

  it("reads each side by its own task id", () => {
    // Every session holds a result for both ids. Reading After by Before's id
    // would find errors of 5 there instead of 0.
    const both = (own: string, other: string, ownErrors: number[]) =>
      ownErrors.map((n, i) => ({
        id: `${own}-s${i}`,
        participant_id: `${own}-p${i}`,
        task_results: [
          result(own, { error_count: n }),
          result(other, { error_count: 5 }),
        ],
        sus_answers: [],
        instrument_answers: [],
      }));
    const row = compareTask(
      PAIR,
      both(BUY_BEFORE.id, BUY_AFTER.id, [1, 2, 3]),
      both(BUY_AFTER.id, BUY_BEFORE.id, [0, 0, 1]),
      "errors",
    );
    expect(row.nBefore).toBe(3);
    expect(row.nAfter).toBe(3);
    expect(row.before).toBeCloseTo(2, 9);
    expect(row.after).toBeCloseTo(1 / 3, 9);
  });
});
