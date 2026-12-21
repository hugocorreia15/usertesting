import { describe, it, expect } from "vitest";
import {
  matchTasks,
  taskNameKey,
  type ComparableTask,
  type TaskMatch,
} from "../compare-versions";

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
