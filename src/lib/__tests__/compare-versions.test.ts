import { beforeAll, describe, it, expect } from "vitest";
import {
  changeText,
  compareQuestionnaires,
  compareTask,
  comparisonNotes,
  comparisonTable,
  FEW_PER_SIDE,
  intervalText,
  matchTasks,
  MEASURES,
  MIN_PER_SIDE,
  noticeLines,
  ownQuestionnaires,
  readingText,
  readInterval,
  taskNameKey,
  valueText,
  type ComparableResult,
  type ComparableSession,
  type ComparableTask,
  type ComparableTemplate,
  type ComparisonNotes,
  type ComparisonRow,
  type ComparisonSide,
  type TaskMatch,
  type TaskPair,
} from "../compare-versions";
import { customKey, emptyDefinition } from "../custom-instruments";
import { toCsv, type ExportTable } from "../export-data";
import type { InstrumentAnswerRow } from "../instruments";
import {
  confidenceInterval95,
  geometricMean,
  susConfidenceInterval95,
} from "../stats";
import { calculateSusScore } from "../sus";
import { computeAnalytics } from "@/hooks/use-analytics";
import type { TemplateWithRelations, TestSessionWithRelations } from "@/types";
import type { CustomInstrument } from "@/types/database";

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
    it("reads an interval with an end that is not a number as too few to tell, never better or worse", () => {
      // A count that is not a number makes every end NaN. Lower is better for
      // errors, so NaN read as "not above 0" would have said Better after.
      const row = compareTask(
        PAIR,
        before([...errors(2, 3, 1, 2), { error_count: Number.NaN, completion_status: "failure" }]),
        after(errors(0, 1, 0, 0, 1)),
        "errors",
      );
      expect(row.reading).toBe("too_few");
      expect(row.change).toBeNull();
      expect(row.low).toBeNull();
      expect(row.high).toBeNull();
      expect(changeText(row)).toBe("");
      expect(intervalText(row)).toBe("");
      for (const betterWhen of ["higher", "lower"] as const) {
        expect(readInterval(Number.NaN, Number.NaN, betterWhen)).toBe("too_few");
        expect(readInterval(-2, Number.NaN, betterWhen)).toBe("too_few");
        expect(readInterval(Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY, betterWhen)).toBe("too_few");
        expect(readInterval(1, Number.POSITIVE_INFINITY, betterWhen)).toBe("too_few");
      }
    });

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

// ---------------------------------------------------------------------------
// Questionnaires, notices, text and the CSV table. The invented transit
// ticket app once more: v1 is Before and v2 is After.

/** U+2212, the minus sign the page uses. Never a hyphen. */
const M = "\u2212";

/**
 * Ten SUS answers that score exactly `score`, a multiple of 2.5 from 0 to
 * 100: the contributions are spread as evenly as they go over the ten items.
 */
function susAnswers(score: number) {
  const total = score / 2.5;
  return Array.from({ length: 10 }, (_, i) => {
    const contribution = Math.floor(total / 10) + (i < total % 10 ? 1 : 0);
    const question_number = i + 1;
    return {
      question_number,
      score: question_number % 2 === 1 ? 1 + contribution : 5 - contribution,
    };
  });
}

/** Six NASA-TLX ratings spread around `overall`, so only their mean is it. */
function tlxAnswers(overall: number): InstrumentAnswerRow[] {
  return [-25, -15, -5, 5, 15, 25].map((offset, i) => ({
    instrument: "nasa_tlx",
    item_number: i + 1,
    score: overall + offset,
  }));
}

/** Eight UEQ-S answers (1 to 7) giving these pragmatic and hedonic scores. */
function ueqAnswers(pragmatic: number, hedonic: number): InstrumentAnswerRow[] {
  return Array.from({ length: 8 }, (_, i) => ({
    instrument: "ueq_s",
    item_number: i + 1,
    score: (i < 4 ? pragmatic : hedonic) + 4,
  }));
}

function session(
  id: string,
  fields: Partial<ComparableSession> = {},
): ComparableSession {
  return {
    id,
    participant_id: `${id}-person`,
    task_results: [],
    sus_answers: [],
    instrument_answers: [],
    ...fields,
  };
}

function template(
  id: string,
  instruments: string[],
  template_tasks: ComparableTask[] = [],
): ComparableTemplate {
  return {
    id,
    name: id === "v1" ? "Transit ticket app" : "Transit ticket app v2",
    instruments,
    template_tasks,
  };
}

function side(
  tpl: ComparableTemplate,
  sessions: ComparableSession[],
  pilotCount = 0,
): ComparisonSide {
  return { template: tpl, sessions, pilotCount };
}

const SUS_BEFORE = [60, 62.5, 57.5, 65];
const SUS_AFTER = [75, 80, 72.5, 77.5, 85];

const susSessions = (prefix: string, scores: number[]) =>
  scores.map((s, i) =>
    session(`${prefix}${i}`, { sus_answers: susAnswers(s) }),
  );

describe("the fixtures", () => {
  it("build SUS answers that score what they say", () => {
    for (const score of [...SUS_BEFORE, ...SUS_AFTER, 0, 100, 97.5]) {
      expect(calculateSusScore(susAnswers(score))).toBe(score);
    }
  });
});

describe("compareQuestionnaires", () => {
  describe("SUS in both versions", () => {
    const before = side(template("v1", ["sus"]), [
      ...susSessions("b", SUS_BEFORE),
      // Nine answers: no score, so not counted.
      session("b-nine", { sus_answers: susAnswers(90).slice(0, 9) }),
    ]);
    const after = side(template("v2", ["sus"]), susSessions("a", SUS_AFTER));

    it("compares the scores with a Welch interval and reads higher as better", () => {
      const { rows, onlyOneSide } = compareQuestionnaires(before, after);
      expect(onlyOneSide).toEqual([]);
      expect(rows).toHaveLength(1);
      const [row] = rows;
      // Means 61.25 and 78. df 6.87 rounds down to 6, t 2.447, margin 6.58.
      expect(row.measure).toBe("sus");
      expect(row.pair).toBeUndefined();
      expect(row.nBefore).toBe(4);
      expect(row.nAfter).toBe(5);
      expect(row.before).toBeCloseTo(61.25, 9);
      expect(row.after).toBeCloseTo(78, 9);
      expect(row.change).toBeCloseTo(16.75, 9);
      expect(row.low).toBeCloseTo(10.17, 2);
      expect(row.high).toBeCloseTo(23.33, 2);
      expect(row.reading).toBe("better");
    });

    it("gives each side its own SUS interval, as the tiles show it", () => {
      const [row] = compareQuestionnaires(before, after).rows;
      expect(row.sides).toEqual({
        before: susConfidenceInterval95(SUS_BEFORE),
        after: susConfidenceInterval95(SUS_AFTER),
      });
    });

    it("keeps a side's SUS interval within 0 to 100", () => {
      const high = [100, 95, 100];
      const [row] = compareQuestionnaires(
        before,
        side(template("v2", ["sus"]), susSessions("a", high)),
      ).rows;
      expect(confidenceInterval95(high)!.high).toBeGreaterThan(100);
      expect(row.sides!.after!.high).toBe(100);
    });
  });

  it("leaves out SUS asked in one version and names that version", () => {
    const withSus = template("v1", ["sus"]);
    const without = template("v2", []);
    const b = susSessions("b", SUS_BEFORE);
    const a = susSessions("a", SUS_AFTER);

    const onlyBefore = compareQuestionnaires(
      side(withSus, b),
      side(without, a),
    );
    expect(onlyBefore.rows).toEqual([]);
    expect(onlyBefore.onlyOneSide).toEqual([{ name: "SUS", side: "before" }]);

    const onlyAfter = compareQuestionnaires(side(without, b), side(withSus, a));
    expect(onlyAfter.rows).toEqual([]);
    expect(onlyAfter.onlyOneSide).toEqual([{ name: "SUS", side: "after" }]);
  });

  it("names nothing that neither version asked", () => {
    const result = compareQuestionnaires(
      side(template("v1", []), susSessions("b", SUS_BEFORE)),
      side(template("v2", []), susSessions("a", SUS_AFTER)),
    );
    expect(result).toEqual({ rows: [], onlyOneSide: [] });
  });

  it("names each questionnaire asked in one version, in the order of the page", () => {
    const result = compareQuestionnaires(
      side(template("v1", ["sus", "nasa_tlx"]), []),
      side(template("v2", ["ueq_s", "nasa_tlx"]), []),
    );
    expect(result.rows.map((r) => r.measure)).toEqual(["tlx"]);
    expect(result.onlyOneSide).toEqual([
      { name: "SUS", side: "before" },
      { name: "UEQ-S", side: "after" },
    ]);
  });

  it("compares the NASA-TLX overall score, lower being better", () => {
    const tlx = (prefix: string, overall: number[]) =>
      overall.map((o, i) =>
        session(`${prefix}${i}`, { instrument_answers: tlxAnswers(o) }),
      );
    const before = tlx("b", [60, 55, 65, 70, 50]);
    const after = tlx("a", [30, 35, 25, 40, 30]);
    const { rows } = compareQuestionnaires(
      side(template("v1", ["nasa_tlx"]), before),
      side(template("v2", ["nasa_tlx"]), after),
    );
    expect(rows).toHaveLength(1);
    const [row] = rows;
    expect(row.measure).toBe("tlx");
    expect(row.nBefore).toBe(5);
    expect(row.before).toBeCloseTo(60, 9);
    expect(row.after).toBeCloseTo(32, 9);
    expect(row.change).toBeCloseTo(-28, 9);
    expect(row.reading).toBe("better");
    expect(row.sides).toEqual({
      before: confidenceInterval95([60, 55, 65, 70, 50]),
      after: confidenceInterval95([30, 35, 25, 40, 30]),
    });
  });

  it("compares the three UEQ-S scales, pragmatic, hedonic and overall", () => {
    const ueq = (prefix: string, scores: [number, number][]) =>
      scores.map(([p, h], i) =>
        session(`${prefix}${i}`, { instrument_answers: ueqAnswers(p, h) }),
      );
    const before = ueq("b", [
      [1, 0],
      [2, 1],
      [1, 1],
      [0, 0],
    ]);
    const after = ueq("a", [
      [2, 2],
      [3, 2],
      [2, 1],
      [3, 3],
    ]);
    const { rows } = compareQuestionnaires(
      side(template("v1", ["ueq_s"]), before),
      side(template("v2", ["ueq_s"]), after),
    );
    expect(rows.map((r) => r.measure)).toEqual([
      "ueq_pragmatic",
      "ueq_hedonic",
      "ueq_overall",
    ]);
    const [pragmatic, hedonic, overall] = rows;
    expect(pragmatic.before).toBeCloseTo(1, 9);
    expect(pragmatic.after).toBeCloseTo(2.5, 9);
    expect(hedonic.before).toBeCloseTo(0.5, 9);
    expect(hedonic.after).toBeCloseTo(2, 9);
    expect(overall.before).toBeCloseTo(0.75, 9);
    expect(overall.after).toBeCloseTo(2.25, 9);
    expect(pragmatic.sides).toEqual({
      before: confidenceInterval95([1, 2, 1, 0]),
      after: confidenceInterval95([2, 3, 2, 3]),
    });
    for (const row of rows) expect(row.reading).toBe("better");
  });

  it("orders the rows SUS, NASA-TLX, then the UEQ-S scales", () => {
    const all = ["ueq_s", "nasa_tlx", "sus"];
    const { rows } = compareQuestionnaires(
      side(template("v1", all), []),
      side(template("v2", all), []),
    );
    expect(rows.map((r) => r.measure)).toEqual([
      "sus",
      "tlx",
      "ueq_pragmatic",
      "ueq_hedonic",
      "ueq_overall",
    ]);
  });

  it("keeps a questionnaire both versions asked as too few when one side has no answers", () => {
    const all = ["sus", "nasa_tlx", "ueq_s"];
    const before = [0, 1, 2].map((i) =>
      session(`b${i}`, {
        sus_answers: susAnswers(SUS_BEFORE[i]),
        instrument_answers: [...tlxAnswers(50), ...ueqAnswers(1, 1)],
      }),
    );
    const after = [0, 1, 2].map((i) => session(`a${i}`));
    const { rows, onlyOneSide } = compareQuestionnaires(
      side(template("v1", all), before),
      side(template("v2", all), after),
    );
    expect(onlyOneSide).toEqual([]);
    expect(rows).toHaveLength(5);
    for (const row of rows) {
      expect(row).toMatchObject({
        nBefore: 3,
        nAfter: 0,
        after: null,
        change: null,
        low: null,
        high: null,
        reading: "too_few",
        sides: { after: null },
      });
      expect(row.sides!.before).not.toBeNull();
      expectNoNaN(row);
    }
  });

  it("reads equal sides with no spread as no clear difference, with no interval", () => {
    const flat = (prefix: string) =>
      [0, 1, 2].map((i) =>
        session(`${prefix}${i}`, { instrument_answers: tlxAnswers(45) }),
      );
    const [row] = compareQuestionnaires(
      side(template("v1", ["nasa_tlx"]), flat("b")),
      side(template("v2", ["nasa_tlx"]), flat("a")),
    ).rows;
    expect(row).toMatchObject({
      before: 45,
      after: 45,
      change: 0,
      low: null,
      high: null,
      reading: "unclear",
    });
  });
});

describe("comparisonNotes", () => {
  const people = (prefix: string, ids: string[]) =>
    ids.map((participant_id, i) =>
      session(`${prefix}${i}`, { participant_id }),
    );

  it("counts sessions, pilots, people in both versions and small sides", () => {
    const notes = comparisonNotes(
      side(
        template("v1", []),
        people("b", ["p1", "p2", "p3", "p4", "p5", "p6"]),
        3,
      ),
      side(template("v2", []), people("a", ["p5", "p6", "p7", "p8"]), 1),
    );
    expect(notes).toEqual({
      sessions: { before: 6, after: 4 },
      pilots: { before: 3, after: 1 },
      sharedParticipants: 2,
      few: ["after"],
    });
  });

  it("counts a person with several sessions once", () => {
    const notes = comparisonNotes(
      side(template("v1", []), people("b", ["p1", "p1", "p2"])),
      side(template("v2", []), people("a", ["p1", "p1"])),
    );
    expect(notes.sharedParticipants).toBe(1);
  });

  it("lists both sides as few, a side with no sessions included", () => {
    const notes = comparisonNotes(
      side(template("v1", []), []),
      side(template("v2", []), people("a", ["p1", "p2", "p3", "p4"])),
    );
    expect(notes.few).toEqual(["before", "after"]);
    expect(notes.sessions).toEqual({ before: 0, after: 4 });
  });

  it("lists no side as few from five sessions on", () => {
    const five = ["p1", "p2", "p3", "p4", "p5"];
    const notes = comparisonNotes(
      side(template("v1", []), people("b", five)),
      side(template("v2", []), people("a", ["q1", "q2", "q3", "q4", "q5"])),
    );
    expect(notes.few).toEqual([]);
    expect(notes.sharedParticipants).toBe(0);
  });
});

describe("noticeLines", () => {
  function notes(fields: Partial<ComparisonNotes> = {}): ComparisonNotes {
    return {
      sessions: { before: 8, after: 8 },
      pilots: { before: 0, after: 0 },
      sharedParticipants: 0,
      few: [],
      ...fields,
    };
  }

  it("says nothing when there is nothing to say", () => {
    expect(noticeLines(notes(), [])).toEqual([]);
  });

  it("counts the pilot sessions left out of each side", () => {
    expect(noticeLines(notes({ pilots: { before: 3, after: 1 } }), [])).toEqual(
      [
        "3 pilot sessions in Before are left out, as on the Analytics page.",
        "1 pilot session in After is left out, as on the Analytics page.",
      ],
    );
  });

  it("counts the participants recorded in both versions, not people", () => {
    const rest =
      "in both versions. They had seen the tasks before, and the intervals treat the two groups as different people.";
    expect(noticeLines(notes({ sharedParticipants: 2 }), [])).toEqual([
      `2 participants were recorded ${rest}`,
    ]);
    expect(noticeLines(notes({ sharedParticipants: 1 }), [])).toEqual([
      `1 participant was recorded ${rest}`,
    ]);
  });

  it("names a questionnaire asked in only one version", () => {
    expect(
      noticeLines(notes(), [
        { name: "SUS", side: "before" },
        { name: "UEQ-S", side: "after" },
      ]),
    ).toEqual([
      "SUS was asked only in Before, so it is not compared.",
      "UEQ-S was asked only in After, so it is not compared.",
    ]);
  });

  it("warns of wide intervals on a side with few sessions", () => {
    expect(
      noticeLines(
        notes({ sessions: { before: 8, after: 4 }, few: ["after"] }),
        [],
      ),
    ).toEqual([
      "Fewer than 5 completed sessions in After, so the intervals are wide.",
    ]);
    expect(
      noticeLines(
        notes({ sessions: { before: 3, after: 4 }, few: ["before", "after"] }),
        [],
      ),
    ).toEqual([
      "Fewer than 5 completed sessions in Before and After, so the intervals are wide.",
    ]);
  });

  it("says a side has no completed sessions in place of the few line", () => {
    expect(
      noticeLines(
        notes({
          sessions: { before: 0, after: 3 },
          few: ["before", "after"],
        }),
        [],
      ),
    ).toEqual([
      "No completed sessions in Before yet.",
      "Fewer than 5 completed sessions in After, so the intervals are wide.",
    ]);
    expect(
      noticeLines(
        notes({
          sessions: { before: 0, after: 0 },
          few: ["before", "after"],
        }),
        [],
      ),
    ).toEqual([
      "No completed sessions in Before yet.",
      "No completed sessions in After yet.",
    ]);
  });

  it("says why After is empty when all its sessions are pilots", () => {
    const lines = noticeLines(
      comparisonNotes(
        side(template("v1", []), susSessions("b", [...SUS_AFTER, 70, 90])),
        side(template("v2", []), [], 7),
      ),
      [],
    );
    expect(lines).toEqual([
      "7 pilot sessions in After are left out, as on the Analytics page.",
      "No completed sessions in After yet.",
    ]);
  });

  it("orders pilots, people, questionnaires, then small sides", () => {
    expect(
      noticeLines(
        notes({
          sessions: { before: 4, after: 6 },
          pilots: { before: 0, after: 2 },
          sharedParticipants: 1,
          few: ["before"],
        }),
        [{ name: "NASA-TLX", side: "after" }],
      ),
    ).toEqual([
      "2 pilot sessions in After are left out, as on the Analytics page.",
      "1 participant was recorded in both versions. They had seen the tasks before, and the intervals treat the two groups as different people.",
      "NASA-TLX was asked only in After, so it is not compared.",
      "Fewer than 5 completed sessions in Before, so the intervals are wide.",
    ]);
  });
});

describe("own questionnaires", () => {
  const CONFIDENCE = "Confidence with the ticket app";

  function own(id: string, fields: Partial<CustomInstrument> = {}): CustomInstrument {
    const base = emptyDefinition("en");
    return {
      ...base,
      name: CONFIDENCE,
      items: base.items.map((item) => ({ ...item, text: `Statement ${item.number}` })),
      id,
      template_id: "v1",
      sort_order: 0,
      revision: 1,
      archived_at: null,
      superseded_by: null,
      created_at: "2026-01-01T00:00:00Z",
      ...fields,
    };
  }

  function asking(id: string, list?: CustomInstrument[], sessions: ComparableSession[] = []) {
    return side({ ...template(id, ["sus"]), custom_instruments: list }, sessions);
  }

  const compared = (before?: CustomInstrument[], after?: CustomInstrument[]) =>
    ownQuestionnaires(asking("v1", before), asking("v2", after));

  const quiet: ComparisonNotes = {
    sessions: { before: 8, after: 8 },
    pilots: { before: 0, after: 0 },
    sharedParticipants: 0,
    few: [],
  };

  it("says both templates have it now, and that only SUS, NASA-TLX and UEQ-S are compared", () => {
    const result = compared([own("q1")], [own("q2")]);
    expect(result).toEqual([{ name: CONFIDENCE, asked: "same" }]);
    expect(noticeLines(quiet, [], result)).toEqual([
      `"${CONFIDENCE}" is in both templates as they are now, but only SUS, NASA-TLX and UEQ-S are compared here. Analytics shows its scores.`,
    ]);
  });

  it("says it is not the same when an end label changed", () => {
    const result = compared([own("q1")], [own("q2", { high_anchor: "Completely agree" })]);
    expect(result).toEqual([{ name: CONFIDENCE, asked: "different" }]);
    expect(noticeLines(quiet, [], result)).toEqual([
      `"${CONFIDENCE}" is not the same in the two templates as they are now, so its scores cannot be compared.`,
    ]);
  });

  const items = own("q").items;
  it.each<[string, Partial<CustomInstrument>]>([
    ["instructions", { instructions: "Think of the last ticket you bought." }],
    ["language", { language: "pt" }],
    ["item text", { items: [{ ...items[0], text: "Another statement" }, items[1]] }],
    ["scoring", { scoring: "sum" }],
    ["reversed item", { items: [{ ...items[0], reversed: true }, items[1]] }],
  ])("says it is not the same when the %s changed", (_, fields) => {
    expect(compared([own("q1")], [own("q2", fields)])).toEqual([
      { name: CONFIDENCE, asked: "different" },
    ]);
  });

  it("reads a changed source as the same questionnaire", () => {
    expect(compared([own("q1")], [own("q2", { source: "Adapted by the team" })])).toEqual([
      { name: CONFIDENCE, asked: "same" },
    ]);
  });

  it("names the one template that has it", () => {
    expect(compared([own("q1")], [])).toEqual([{ name: CONFIDENCE, asked: "before" }]);
    expect(compared(undefined, [own("q2")])).toEqual([{ name: CONFIDENCE, asked: "after" }]);
    expect(noticeLines(quiet, [], compared([own("q1")], undefined))).toEqual([
      `"${CONFIDENCE}" is only in the Before template as it is now, so it is not compared.`,
    ]);
    expect(noticeLines(quiet, [], compared([], [own("q2")]))).toEqual([
      `"${CONFIDENCE}" is only in the After template as it is now, so it is not compared.`,
    ]);
  });

  it("pairs names that differ only in case, accents or spaces, under Before's name", () => {
    expect(
      compared(
        [own("q1", { name: "Confiança no bilhete" })],
        [own("q2", { name: "  confianca  NO Bilhete " })],
      ),
    ).toEqual([{ name: "Confiança no bilhete", asked: "same" }]);
  });

  it("pairs one of two with the same name, by sort_order, and leaves the other one-sided", () => {
    const second = own("q-second", { sort_order: 2, scale_max: 7 });
    const first = own("q-first", { sort_order: 1 });
    expect(compared([second, first], [own("q2")])).toEqual([
      { name: CONFIDENCE, asked: "same" },
      { name: CONFIDENCE, asked: "before" },
    ]);
    expect(compared([own("q1")], [second, first])).toEqual([
      { name: CONFIDENCE, asked: "same" },
      { name: CONFIDENCE, asked: "after" },
    ]);
  });

  it("pairs an unchanged one first among several of the same name, whatever the order", () => {
    const five = (id: string, sort_order: number) => own(id, { sort_order });
    const seven = (id: string, sort_order: number) => own(id, { sort_order, scale_max: 7 });
    expect(compared([five("a", 1), seven("b", 2)], [seven("c", 1), five("d", 2)])).toEqual([
      { name: CONFIDENCE, asked: "same" },
      { name: CONFIDENCE, asked: "same" },
    ]);
    // The first of Before must not take the only unchanged one of the second.
    expect(compared([seven("a", 1), five("b", 2)], [five("c", 1)])).toEqual([
      { name: CONFIDENCE, asked: "before" },
      { name: CONFIDENCE, asked: "same" },
    ]);
  });

  it("tells names made of symbols apart", () => {
    expect(compared([own("q1", { name: "★" })], [own("q2", { name: "☆" })])).toEqual([
      { name: "★", asked: "before" },
      { name: "☆", asked: "after" },
    ]);
  });

  it("pairs a name with an empty key only with the very same trimmed name", () => {
    // Combining marks alone are all dropped by taskNameKey.
    const acute = "\u0301";
    const circle = "\u20dd";
    expect(taskNameKey(acute)).toBe("");
    expect(taskNameKey(circle)).toBe("");
    expect(compared([own("q1", { name: acute })], [own("q2", { name: circle })])).toEqual([
      { name: acute, asked: "before" },
      { name: circle, asked: "after" },
    ]);
    expect(compared([own("q1", { name: acute })], [own("q2", { name: ` ${acute} ` })])).toEqual([
      { name: acute, asked: "same" },
    ]);
    expect(compared([own("q1", { name: "  " })], [own("q2", { name: acute })])).toEqual([
      { name: "  ", asked: "before" },
      { name: acute, asked: "after" },
    ]);
  });

  it("gives without the third argument the lines it gave before", () => {
    const notes: ComparisonNotes = { ...quiet, pilots: { before: 1, after: 0 } };
    expect(noticeLines(notes, [{ name: "SUS", side: "after" }])).toEqual([
      "1 pilot session in Before is left out, as on the Analytics page.",
      "SUS was asked only in After, so it is not compared.",
    ]);
  });

  it("has nothing to say for templates without their own", () => {
    expect(compared(undefined, undefined)).toEqual([]);
    expect(compared([], [])).toEqual([]);
  });

  it("puts its lines right after the one-sided SUS, NASA-TLX and UEQ-S ones", () => {
    const notes: ComparisonNotes = {
      ...quiet,
      pilots: { before: 1, after: 0 },
      sessions: { before: 8, after: 0 },
      few: ["after"],
    };
    expect(
      noticeLines(notes, [{ name: "SUS", side: "after" }], [{ name: CONFIDENCE, asked: "before" }]),
    ).toEqual([
      "1 pilot session in Before is left out, as on the Analytics page.",
      "SUS was asked only in After, so it is not compared.",
      `"${CONFIDENCE}" is only in the Before template as it is now, so it is not compared.`,
      "No completed sessions in After yet.",
    ]);
  });

  it("adds no row to the questionnaires compared, and nothing to the CSV", () => {
    const answered = (prefix: string, id: string, scores: number[]) =>
      susSessions(prefix, scores).map((s) => ({
        ...s,
        instrument_answers: [1, 2].map((n) => ({ instrument: customKey(id), item_number: n, score: 4 })),
      }));
    const before = asking("v1", [own("q1")], answered("b", "q1", SUS_BEFORE));
    const after = asking("v2", [own("q2")], answered("a", "q2", SUS_AFTER));
    const plainBefore = asking("v1", undefined, susSessions("b", SUS_BEFORE));
    const plainAfter = asking("v2", undefined, susSessions("a", SUS_AFTER));

    expect(compareQuestionnaires(before, after)).toEqual(
      compareQuestionnaires(plainBefore, plainAfter),
    );
    const match = matchTasks([], []);
    expect(toCsv(comparisonTable(before, after, match))).toBe(
      toCsv(comparisonTable(plainBefore, plainAfter, match)),
    );
  });
});

describe("changeText and intervalText", () => {
  function row(
    measure: ComparisonRow["measure"],
    change: number | null,
    low: number | null,
    high: number | null,
    reading: ComparisonRow["reading"] = "unclear",
  ): ComparisonRow {
    return {
      measure,
      nBefore: 5,
      nAfter: 5,
      before: null,
      after: null,
      change,
      low,
      high,
      reading,
    };
  }

  it("writes completion in whole points, the unit once at the end", () => {
    const r = row("completion", 40, -21.1, 78.2);
    expect(changeText(r)).toBe("+40 pts");
    expect(intervalText(r)).toBe(`${M}21 to +78 pts`);
  });

  it("writes time in whole percent, the unit at each end", () => {
    const r = row("time", -36.8, -61.1, 2.6);
    expect(changeText(r)).toBe(`${M}37%`);
    expect(intervalText(r)).toBe(`${M}61% to +3%`);
  });

  it("writes errors, actions, ease, SUS and NASA-TLX with one decimal", () => {
    const errors = row("errors", -1.6, -2.546, -0.654, "better");
    expect(changeText(errors)).toBe(`${M}1.6`);
    expect(intervalText(errors)).toBe(`${M}2.5 to ${M}0.7`);
    const sus = row("sus", 16.75, 10.17, 23.33, "better");
    expect(changeText(sus)).toBe("+16.8");
    expect(intervalText(sus)).toBe("+10.2 to +23.3");
    expect(changeText(row("actions", -4, -5.23, -2.77))).toBe(`${M}4.0`);
    expect(changeText(row("seq", 3, 2.001, 3.999))).toBe("+3.0");
    expect(intervalText(row("tlx", -28, -36.04, -19.96))).toBe(
      `${M}36.0 to ${M}20.0`,
    );
  });

  it("rounds a half away from zero on either side of it", () => {
    expect(changeText(row("sus", -16.75, -23.33, -10.17))).toBe(`${M}16.8`);
  });

  it("writes the UEQ-S scales with two decimals", () => {
    const r = row("ueq_pragmatic", 1.5, 0.625, 2.375, "better");
    expect(changeText(r)).toBe("+1.50");
    expect(intervalText(r)).toBe("+0.63 to +2.38");
    expect(changeText(row("ueq_overall", -0.125, -1, 0.75))).toBe(`${M}0.13`);
  });

  it("writes nothing for a row with too few values", () => {
    const none = row("completion", null, null, null, "too_few");
    expect(changeText(none)).toBe("");
    expect(intervalText(none)).toBe("");
    // Errors 1, 1 against 0, 0: a change, but no spread to rest it on.
    const flat = row("errors", -1, null, null, "too_few");
    expect(changeText(flat)).toBe("");
    expect(intervalText(flat)).toBe("");
  });

  it("writes equal sides with no spread as no change and no interval", () => {
    const r = row("errors", 0, null, null, "unclear");
    expect(changeText(r)).toBe("0");
    expect(intervalText(r)).toBe("");
  });

  it("writes no change, or float noise, as an unsigned zero", () => {
    // Float noise (|x| < 1e-9) must not show a direction.
    expect(changeText(row("errors", -1e-12, -1.2, 1e-12))).toBe("0");
    expect(intervalText(row("errors", -1e-12, -1.2, 1e-12))).toBe(
      `${M}1.2 to 0`,
    );
    expect(changeText(row("time", -1e-12, -30.4, 0.4))).toBe("0%");
    expect(intervalText(row("time", -1e-12, -30.4, -1e-12))).toBe(
      `${M}30% to 0%`,
    );
    expect(changeText(row("completion", 1e-13, -1e-12, 40.2))).toBe("0 pts");
    expect(intervalText(row("completion", 1e-13, -1e-12, 40.2))).toBe(
      "0 to +40 pts",
    );
    expect(changeText(row("ueq_hedonic", 1e-16, -0.5, 0.5))).toBe("0.00");
    expect(intervalText(row("sus", 1e-12, -1e-12, 9.96))).toBe("0 to +10.0");
    expect(changeText(row("seq", -9e-10, -1, 1))).toBe("0");
    // Exactly no change, a negative zero included.
    expect(changeText(row("completion", 0, -37, 37))).toBe("0 pts");
    expect(changeText(row("time", 0, -20, 25))).toBe("0%");
    expect(changeText(row("ueq_overall", 0, -0.5, 0.5))).toBe("0.00");
    expect(changeText(row("errors", -0, -1, 1))).toBe("0");
  });

  it("keeps the sign of a real value that rounds to zero", () => {
    // The reading rests on the unrounded ends, so the text must not put 0
    // inside an interval that the reading says lies on one side of it.
    const completion = row("completion", 0.3, 0.3, 40.2, "better");
    expect(changeText(completion)).toBe("+0 pts");
    expect(intervalText(completion)).toBe("+0 to +40 pts");
    const time = row("time", -30.2, -61.1, -0.4, "better");
    expect(intervalText(time)).toBe(`${M}61% to ${M}0%`);
    expect(changeText(row("time", 0.4, -20, 25))).toBe("+0%");
    expect(changeText(row("ueq_hedonic", -0.004, -0.5, 0.5))).toBe(`${M}0.00`);
    expect(changeText(row("errors", -0.04, -0.9, 0.8))).toBe(`${M}0.0`);
    // From 1e-9 on, a value is a value.
    expect(changeText(row("completion", 1e-9, -10, 10))).toBe("+0 pts");
  });

  it("writes the float noise of the same times in another order as no change", () => {
    // 30, 46, 62 against 62, 46, 30: equal typical times, but the log means
    // are summed in another order and differ in the last bit.
    const r = compareTask(
      PAIR,
      before(times(30, 46, 62)),
      after(times(62, 46, 30)),
      "time",
    );
    expect(r.change).not.toBe(0);
    expect(Math.abs(r.change!)).toBeLessThan(1e-9);
    expect(r.reading).toBe("unclear");
    expect(changeText(r)).toBe("0%");
  });

  it("uses the minus sign, never a hyphen or an em dash", () => {
    const r = row("errors", -1.6, -2.546, -0.654, "better");
    for (const text of [changeText(r), intervalText(r)]) {
      expect(text).not.toMatch(/[-\u2014]/);
    }
  });
});

describe("readingText", () => {
  it("writes each reading in words", () => {
    expect(readingText("better")).toBe("Better after");
    expect(readingText("worse")).toBe("Worse after");
    expect(readingText("unclear")).toBe("No clear difference");
    expect(readingText("too_few")).toBe("Too few to tell");
  });
});

describe("valueText", () => {
  it("rounds a side's value as the CSV does, never showing float noise", () => {
    // 3 of 5, as a division gives it.
    expect(valueText("completion", 59.999999999999986)).toBe("60%");
    expect(valueText("completion", 100)).toBe("100%");
  });

  it("writes time in seconds with one decimal, as elsewhere in the app", () => {
    expect(valueText("time", 45.23456)).toBe("45.2s");
    expect(valueText("time", 8)).toBe("8.0s");
  });

  it("writes the other measures as plain scores, each with its decimals", () => {
    expect(valueText("errors", 1.4)).toBe("1.4");
    expect(valueText("actions", 12)).toBe("12.0");
    expect(valueText("seq", 5.6666667)).toBe("5.7");
    expect(valueText("sus", 72.5)).toBe("72.5");
    expect(valueText("tlx", 31.04)).toBe("31.0");
    expect(valueText("ueq_pragmatic", 1.875)).toBe("1.88");
  });

  it("writes a negative value with the minus sign and a positive one with none", () => {
    expect(valueText("ueq_hedonic", -0.5)).toBe(`${M}0.50`);
    expect(valueText("ueq_overall", 0.5)).toBe("0.50");
    expect(valueText("ueq_hedonic", -0.5)).not.toMatch(/[-\u2014+]/);
  });

  it("writes a value that rounds to zero as an unsigned zero", () => {
    expect(valueText("ueq_overall", -0.001)).toBe("0.00");
    expect(valueText("ueq_overall", -1e-12)).toBe("0.00");
    expect(valueText("errors", 0)).toBe("0.0");
  });

  it("writes nothing for a side with no value", () => {
    expect(valueText("completion", null)).toBe("");
    expect(valueText("time", null)).toBe("");
  });
});

describe("comparisonTable", () => {
  const PASS_BEFORE = task("b-pass", "Add a monthly pass", 2);
  const CHECK_AFTER = task("a-check", "Check the timetable", 2);

  const v1 = template("v1", ["sus"], [BUY_BEFORE, PASS_BEFORE]);
  const v2 = template("v2", ["sus"], [BUY_AFTER, CHECK_AFTER]);

  // Before: Buy has the completion, time and errors of the compareTask tests,
  // one action count and no ease; Add a monthly pass has one error each time.
  const buyBefore: Partial<ComparableResult>[] = [
    {
      completion_status: "success",
      time_seconds: 60,
      error_count: 2,
      action_count: 4,
    },
    { completion_status: "success", time_seconds: 90, error_count: 3 },
    { completion_status: "failure", time_seconds: 45, error_count: 1 },
    { completion_status: "partial", time_seconds: 120, error_count: 2 },
    { completion_status: "failure", time_seconds: 75, error_count: 2 },
  ];
  const buyAfter: Partial<ComparableResult>[] = [
    { completion_status: "success", time_seconds: 40, error_count: 0 },
    { completion_status: "success", time_seconds: 50, error_count: 1 },
    { completion_status: "success", time_seconds: 35, error_count: 0 },
    { completion_status: "success", time_seconds: 70, error_count: 0 },
    { completion_status: "failure", time_seconds: 45, error_count: 1 },
  ];
  const sessionsOn = (
    prefix: string,
    buyId: string,
    buy: Partial<ComparableResult>[],
    otherId: string,
    otherErrors: number,
    sus: number[],
  ) =>
    buy.map((fields, i) =>
      session(`${prefix}${i}`, {
        task_results: [
          result(buyId, fields),
          result(otherId, { error_count: otherErrors }),
        ],
        sus_answers: i < sus.length ? susAnswers(sus[i]) : [],
      }),
    );
  const before = side(
    v1,
    sessionsOn("b", BUY_BEFORE.id, buyBefore, PASS_BEFORE.id, 1, SUS_BEFORE),
  );
  const after = side(
    v2,
    sessionsOn("a", BUY_AFTER.id, buyAfter, CHECK_AFTER.id, 0, SUS_AFTER),
  );
  const match = matchTasks(v1.template_tasks, v2.template_tasks, [
    [PASS_BEFORE.id, CHECK_AFTER.id],
  ]);
  // In beforeAll, not at collection, so a fault fails the tests that see it.
  let table: ExportTable;
  beforeAll(() => {
    table = comparisonTable(before, after, match);
  });

  it("has the columns of the brief, in order", () => {
    expect(table.headers).toEqual([
      "section",
      "measure",
      "task_before",
      "task_after",
      "paired_by",
      "unit",
      "n_before",
      "before",
      "n_after",
      "after",
      "change",
      "ci_low",
      "ci_high",
      "reading",
      "method",
    ]);
  });

  it("puts the questionnaires first, then each pair on every task measure", () => {
    const buy = ["Buy a single ticket", "Buy a single ticket", "name"];
    const pass = ["Add a monthly pass", "Check the timetable", "hand"];
    expect(table.rows.map((r) => r.slice(0, 5))).toEqual([
      ["questionnaire", "SUS", null, null, null],
      ["task", "Completion", ...buy],
      ["task", "Typical time", ...buy],
      ["task", "Errors", ...buy],
      ["task", "Actions", ...buy],
      ["task", "Ease (SEQ)", ...buy],
      ["task", "Completion", ...pass],
      ["task", "Typical time", ...pass],
      ["task", "Errors", ...pass],
      ["task", "Actions", ...pass],
      ["task", "Ease (SEQ)", ...pass],
    ]);
  });

  it("writes rounded plain numbers, the reading as its value", () => {
    const [sus, completion, time, errors] = table.rows;
    expect(sus).toEqual([
      "questionnaire",
      "SUS",
      null,
      null,
      null,
      "0 to 100",
      4,
      61.3,
      5,
      78,
      16.8,
      10.2,
      23.3,
      "better",
      "Welch t interval",
    ]);
    expect(completion.slice(5)).toEqual([
      "% (change in points)",
      5,
      40,
      5,
      80,
      40,
      -21,
      78,
      "unclear",
      "Adjusted Wald interval",
    ]);
    expect(time.slice(5)).toEqual([
      "s (change in %)",
      5,
      73.8,
      5,
      46.6,
      -37,
      -61,
      3,
      "unclear",
      "Welch t interval on log times",
    ]);
    expect(errors.slice(5)).toEqual([
      "per participant",
      5,
      2,
      5,
      0.4,
      -1.6,
      -2.5,
      -0.7,
      "better",
      "Welch t interval",
    ]);
  });

  it("leaves the change and interval of a too few row empty", () => {
    const actions = table.rows[4];
    const ease = table.rows[5];
    const passErrors = table.rows[8];
    expect(actions.slice(5)).toEqual([
      "per participant",
      1,
      4,
      0,
      null,
      null,
      null,
      null,
      "too_few",
      "Welch t interval",
    ]);
    expect(ease.slice(5)).toEqual([
      "1 to 7",
      0,
      null,
      0,
      null,
      null,
      null,
      null,
      "too_few",
      "Welch t interval",
    ]);
    // Errors 1 every time against 0 every time: a change of −1 with no
    // spread, which the row reads as too few, so the file holds no change.
    expect(passErrors.slice(5)).toEqual([
      "per participant",
      5,
      1,
      5,
      0,
      null,
      null,
      null,
      "too_few",
      "Welch t interval",
    ]);
  });

  it("writes no change as 0, never a negative zero", () => {
    // Every Add a monthly pass task a success on both sides: 100 against
    // 100, an adjusted Wald interval of ±36.66 points.
    const passCompletion = table.rows[6];
    expect(passCompletion.slice(6, 14)).toEqual([
      5,
      100,
      5,
      100,
      0,
      -37,
      37,
      "unclear",
    ]);
    for (const r of table.rows) {
      for (const cell of r) expect(Object.is(cell, -0)).toBe(false);
    }
  });

  it("writes a change that rounds to zero as 0, not as −0", () => {
    // Actions 3, 4 (mean 3.5) against thirteen 3s and twelve 4s (3.48): a
    // change of −0.02, which toFixed(1) writes "-0.0".
    const actions = (prefix: string, id: string, counts: number[]) =>
      counts.map((action_count, i) =>
        session(`${prefix}${i}`, {
          task_results: [result(id, { action_count })],
        }),
      );
    const small = comparisonTable(
      side(
        template("v1", [], [BUY_BEFORE]),
        actions("b", BUY_BEFORE.id, [3, 4]),
      ),
      side(
        template("v2", [], [BUY_AFTER]),
        actions("a", BUY_AFTER.id, [
          ...Array<number>(13).fill(3),
          ...Array<number>(12).fill(4),
        ]),
      ),
      matchTasks([BUY_BEFORE], [BUY_AFTER]),
    );
    const row = small.rows[3];
    expect(row[1]).toBe("Actions");
    expect(row[13]).toBe("unclear");
    expect(Object.is(row[10], 0)).toBe(true);
  });

  it("writes float noise as 0, never −0", () => {
    // The same times in another order: a time change of about −4e-14 %.
    const timed = (prefix: string, id: string, t: number[]) =>
      t.map((time_seconds, i) =>
        session(`${prefix}${i}`, {
          task_results: [result(id, { time_seconds })],
        }),
      );
    const noisy = comparisonTable(
      side(
        template("v1", [], [BUY_BEFORE]),
        timed("b", BUY_BEFORE.id, [30, 46, 62]),
      ),
      side(
        template("v2", [], [BUY_AFTER]),
        timed("a", BUY_AFTER.id, [62, 46, 30]),
      ),
      matchTasks([BUY_BEFORE], [BUY_AFTER]),
    );
    const row = noisy.rows[1];
    expect(row[1]).toBe("Typical time");
    expect(Object.is(row[10], 0)).toBe(true);
  });

  it("holds only plain numbers or nothing in the number columns", () => {
    for (const r of table.rows) {
      for (const cell of r.slice(6, 13)) {
        expect(cell === null || typeof cell === "number").toBe(true);
      }
    }
  });

  it("makes a CSV with an empty cell for each value it has not", () => {
    const lines = toCsv(table).split("\n");
    expect(lines[0]).toBe(
      "section,measure,task_before,task_after,paired_by,unit,n_before,before,n_after,after,change,ci_low,ci_high,reading,method",
    );
    expect(lines[1]).toBe(
      "questionnaire,SUS,,,,0 to 100,4,61.3,5,78,16.8,10.2,23.3,better,Welch t interval",
    );
    expect(lines[5]).toBe(
      "task,Actions,Buy a single ticket,Buy a single ticket,name,per participant,1,4,0,,,,,too_few,Welch t interval",
    );
  });

  it("starts with the tasks when neither version asked a questionnaire", () => {
    const plain = comparisonTable(
      side(template("v1", [], v1.template_tasks), before.sessions),
      side(template("v2", [], v2.template_tasks), after.sessions),
      match,
    );
    expect(plain.rows).toHaveLength(10);
    expect(plain.rows[0].slice(0, 2)).toEqual(["task", "Completion"]);
  });

  it("writes the UEQ-S range and negative scores with a plain minus", () => {
    const ueq = (prefix: string, scores: [number, number][]) =>
      scores.map(([p, h], i) =>
        session(`${prefix}${i}`, { instrument_answers: ueqAnswers(p, h) }),
      );
    const low = comparisonTable(
      side(template("v1", ["ueq_s"], v1.template_tasks), ueq("b", [[-2, -1], [-1, -2], [-2, -2], [-1, -1]])),
      side(template("v2", ["ueq_s"], v2.template_tasks), ueq("a", [[1, 0], [0, 1], [1, 1], [0, 0]])),
      match,
    );
    const rows = low.rows.filter((r) => String(r[1]).startsWith("UEQ-S"));
    expect(rows).toHaveLength(3);
    for (const r of rows) expect(r[5]).toBe("-3 to +3");
    // The page keeps its typographic minus.
    expect(MEASURES.ueq_overall.unit).toBe("\u22123 to +3");
    const csv = toCsv(low);
    expect(csv).toContain("questionnaire,UEQ-S pragmatic quality,,,,-3 to +3,4,-1.5,4,0.5,");
    expect(csv).not.toContain("\u2212");
  });
});
