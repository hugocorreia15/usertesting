import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearLocalTask,
  newSenderId,
  loadLocalTask,
  saveLocalTask,
  takeInStored,
  unsentRows,
  type LocalTask,
} from "../during-answers-store";

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

const task: LocalTask = {
  resetAt: null,
  senderId: "3b1c1f3e-8f0e-4c53-9c63-2f1f5e0a7a11",
  lastOrder: 2000,
  answers: {
    q1: { text: "1½", notUnderstood: false, firstAt: 1000, lastAt: 2000, order: 2000, sent: false },
  },
};

describe("during-answers-store", () => {
  it("round-trips a task and clears it", () => {
    saveLocalTask("tr1", task);
    expect(loadLocalTask("tr1")).toEqual(task);
    expect(localStorage.getItem("avalux-steps-tr1")).not.toBeNull();
    clearLocalTask("tr1");
    expect(loadLocalTask("tr1")).toBeNull();
  });

  it("loads corrupt JSON as null", () => {
    localStorage.setItem("avalux-steps-tr1", "{nope");
    expect(loadLocalTask("tr1")).toBeNull();
  });

  it("keeps values in memory when localStorage throws", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("denied");
    });
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("denied");
    });
    saveLocalTask("tr9", task);
    expect(loadLocalTask("tr9")).toEqual(task);
    clearLocalTask("tr9");
    expect(loadLocalTask("tr9")).toBeNull();
  });

  it("builds rows only for unsent answers", () => {
    const rows = unsentRows(
      "tr1",
      {
        resetAt: null,
        senderId: "s",
        lastOrder: 3,
        answers: {
          sent: { text: "5", notUnderstood: false, firstAt: 1, lastAt: 1, order: 1, sent: true },
          half: { text: "1½", notUnderstood: false, firstAt: 1000, lastAt: 2000, order: 2000, sent: false },
        },
      },
      5000,
    );
    expect(rows).toEqual([
      {
        task_result_id: "tr1",
        question_id: "half",
        answer_text: "1½",
        number_value: 1.5,
        not_understood: false,
        sender_id: "s",
        sender_order: 2000,
        first_answered_at: new Date(1000).toISOString(),
        last_changed_at: new Date(2000).toISOString(),
        received_at: new Date(5000).toISOString(),
      },
    ]);
  });

  it("sends zero as a number and a cleared field as nulls", () => {
    const rows = unsentRows(
      "tr1",
      {
        resetAt: null,
        senderId: "s",
        lastOrder: 3,
        answers: {
          zero: { text: "0", notUnderstood: false, firstAt: 1, lastAt: 1, order: 1, sent: false },
          empty: { text: "", notUnderstood: false, firstAt: 1, lastAt: 2, order: 2, sent: false },
          unsure: { text: "", notUnderstood: true, firstAt: 1, lastAt: 3, order: 3, sent: false },
        },
      },
      9,
    );
    const by = Object.fromEntries(rows.map((r) => [r.question_id, r]));
    expect(by.zero).toMatchObject({ answer_text: "0", number_value: 0 });
    expect(by.empty).toMatchObject({ answer_text: null, number_value: null, not_understood: false });
    expect(by.unsure).toMatchObject({ number_value: null, not_understood: true });
  });

  it("falls back to memory when only setItem throws, so no stale copy comes back", () => {
    saveLocalTask("tr5", task);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota");
    });
    const newer = { ...task, answers: { q1: { ...task.answers.q1, text: "12" } } };
    saveLocalTask("tr5", newer);
    expect(loadLocalTask("tr5")?.answers.q1.text).toBe("12");
    expect(localStorage.getItem("avalux-steps-tr5")).toBeNull();
    clearLocalTask("tr5");
    expect(loadLocalTask("tr5")).toBeNull();
  });

  it("skips bad entries and keeps the good ones", () => {
    localStorage.setItem(
      "avalux-steps-tr1",
      JSON.stringify({
        resetAt: null,
        senderId: "s",
        lastOrder: 5,
        answers: {
          bad: null,
          worse: { text: 1 },
          good: { text: "3", notUnderstood: false, firstAt: 1, lastAt: 2, order: 2, sent: false },
        },
      }),
    );
    expect(Object.keys(loadLocalTask("tr1")!.answers)).toEqual(["good"]);
  });

  it("gives a stored task without sender fields an id and an order, and keeps them", () => {
    localStorage.setItem(
      "avalux-steps-tr1",
      JSON.stringify({
        resetAt: null,
        answers: { q1: { text: "3", notUnderstood: false, firstAt: 1, lastAt: 700, sent: false } },
      }),
    );
    const first = loadLocalTask("tr1")!;
    expect(first.senderId).toMatch(/^[0-9a-f-]{36}$/);
    // An entry without an order is still usable: it gets the next one.
    expect(first.answers.q1.order).toBe(1);
    expect(first.lastOrder).toBe(1);
    expect(loadLocalTask("tr1")!.senderId).toBe(first.senderId);
  });

  it("replaces a stored sender id that is not a UUID", () => {
    localStorage.setItem(
      "avalux-steps-tr1",
      JSON.stringify({ resetAt: null, senderId: "not-a-uuid", lastOrder: 0, answers: {} }),
    );
    const t = loadLocalTask("tr1")!;
    expect(t.senderId).not.toBe("not-a-uuid");
    expect(t.senderId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  });

  it("makes a new sender id when lastOrder is missing or invalid, keeping the entries", () => {
    const sender = "3b1c1f3e-8f0e-4c53-9c63-2f1f5e0a7a11";
    const entry = { text: "1", notUnderstood: false, firstAt: 1, lastAt: 1, order: 9, sent: false };
    for (const lastOrder of [undefined, "x", -1, 1.5]) {
      localStorage.setItem(
        "avalux-steps-tr1",
        JSON.stringify({ resetAt: null, senderId: sender, lastOrder, answers: { a: entry } }),
      );
      const t = loadLocalTask("tr1")!;
      expect(t.senderId).not.toBe(sender);
      expect(t.lastOrder).toBe(9);
      expect(t.answers.a.text).toBe("1");
      localStorage.clear();
    }
  });

  it("raises a missing or too low lastOrder to the highest entry order", () => {
    const entry = (order: number) => ({ text: "1", notUnderstood: false, firstAt: 1, lastAt: 1, order, sent: false });
    localStorage.setItem(
      "avalux-steps-tr1",
      JSON.stringify({
        resetAt: null,
        senderId: "3b1c1f3e-8f0e-4c53-9c63-2f1f5e0a7a11",
        lastOrder: 2,
        answers: { a: entry(9), b: entry(4) },
      }),
    );
    expect(loadLocalTask("tr1")!.lastOrder).toBe(9);
  });

  it("rejects times Postgres cannot store: after year 9999 or before 1970", () => {
    const e = (lastAt: number, order: number) => ({
      text: "1", notUnderstood: false, firstAt: 1, lastAt, order, sent: false,
    });
    localStorage.setItem(
      "avalux-steps-tr1",
      JSON.stringify({
        resetAt: null,
        senderId: "3b1c1f3e-8f0e-4c53-9c63-2f1f5e0a7a11",
        lastOrder: 4,
        answers: { last: e(253402300799999, 1), over: e(253402300800000, 2), neg: e(-1, 3) },
      }),
    );
    expect(Object.keys(loadLocalTask("tr1")!.answers)).toEqual(["last"]);
  });

  it("treats an entry with a time outside the date range as bad", () => {
    localStorage.setItem(
      "avalux-steps-tr1",
      JSON.stringify({
        resetAt: null,
        senderId: "3b1c1f3e-8f0e-4c53-9c63-2f1f5e0a7a11",
        lastOrder: 2,
        answers: {
          far: { text: "1", notUnderstood: false, firstAt: 1, lastAt: 9e15, order: 1, sent: false },
          good: { text: "1", notUnderstood: false, firstAt: 1, lastAt: 5, order: 2, sent: false },
        },
      }),
    );
    expect(Object.keys(loadLocalTask("tr1")!.answers)).toEqual(["good"]);
    expect(() => unsentRows("tr1", loadLocalTask("tr1")!, 1)).not.toThrow();
  });

  it("makes a valid v4 UUID without crypto.randomUUID", () => {
    vi.stubGlobal("crypto", { getRandomValues: crypto.getRandomValues.bind(crypto) });
    const id = newSenderId();
    vi.unstubAllGlobals();
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it("puts the sender and the order in each row", () => {
    const [row] = unsentRows("tr1", task, 9);
    expect(row).toMatchObject({ sender_id: task.senderId, sender_order: 2000 });
  });
});

describe("takeInStored", () => {
  const entry = (text: string, order: number, over = {}) => ({
    text, notUnderstood: false, firstAt: order, lastAt: order, order, sent: false, ...over,
  });
  const OTHER = "9c1c1f3e-8f0e-4c53-9c63-2f1f5e0a7a22";
  const RESET = "2026-01-01T10:00:00.5+00:00";
  const store = (over: Partial<LocalTask>) =>
    localStorage.setItem(
      "avalux-steps-tr1",
      JSON.stringify({ resetAt: null, senderId: OTHER, lastOrder: 50, answers: {}, ...over }),
    );
  const own = (over: Partial<LocalTask> = {}): LocalTask => ({
    ...structuredClone(task), lastOrder: 20, answers: { q1: entry("1", 20) }, ...over,
  });

  it("takes only entries newer than this copy, with the order and the sender", () => {
    store({ answers: { q1: entry("old", 10), q2: entry("2", 30), gone: entry("9", 20) } });
    const copy = own();
    expect(takeInStored("tr1", copy, null)).toEqual({ questionIds: ["q2"], unsettled: [] });
    expect(Object.fromEntries(Object.entries(copy.answers).map(([q, a]) => [q, a.text]))).toEqual({
      q1: "1", q2: "2",
    });
    expect(copy.lastOrder).toBe(50);
    expect(copy.senderId).toBe(OTHER);
  });

  it("keeps the earliest first time of a field typed in both", () => {
    store({ answers: { q1: entry("4", 30) } });
    const copy = own();
    takeInStored("tr1", copy, null);
    expect(copy.answers.q1).toMatchObject({ text: "4", firstAt: 20, lastAt: 30, order: 30 });
  });

  it("takes only unsent entries from a tab that had not seen the reset, and says so", () => {
    store({ answers: { q1: entry("1", 20), q2: entry("2", 30, { sent: true }), q3: entry("3", 40) } });
    const copy = own({ resetAt: RESET });
    expect(takeInStored("tr1", copy, RESET)).toEqual({ questionIds: ["q3"], unsettled: ["q3"] });
    expect(Object.keys(copy.answers)).toEqual(["q1", "q3"]);
  });

  it("takes a sent one as well when this copy has an older value for that field", () => {
    store({ answers: { q1: entry("13", 30, { sent: true }), q2: entry("2", 40, { sent: true }) } });
    const copy = own({ resetAt: RESET });
    expect(takeInStored("tr1", copy, RESET)).toEqual({ questionIds: ["q1"], unsettled: ["q1"] });
    expect(copy.answers.q1.text).toBe("13");
  });

  it("takes everything newer from a tab that has seen a later reset", () => {
    store({ resetAt: RESET, answers: { q1: entry("1", 20), q2: entry("2", 30, { sent: true }) } });
    expect(takeInStored("tr1", own(), null)).toEqual({ questionIds: ["q2"], unsettled: [] });
  });

  it("names an entry the other tab has given up, because its value may be overtaken", () => {
    store({ answers: { q2: entry("2", 30) } });
    const copy = own();
    expect(takeInStored("tr1", copy, null)).toEqual({ questionIds: ["q2"], unsettled: ["q1"] });
    expect(copy.answers.q1.text).toBe("1");
    // Once only: nothing was written since.
    expect(takeInStored("tr1", copy, null)).toEqual({ questionIds: [], unsettled: [] });
  });

  it("takes a newer value for a field it has, also one older than its own last change", () => {
    // Possible after storage was cleared, when a copy can miss a change.
    store({ lastOrder: 20, answers: { q1: entry("4", 18) } });
    const copy = own({ answers: { q1: entry("1", 10) } });
    expect(takeInStored("tr1", copy, null).questionIds).toEqual(["q1"]);
    expect(copy.answers.q1.text).toBe("4");
  });

  it.each([
    ["nothing is stored", () => localStorage.clear()],
    ["the stored copy is corrupt", () => localStorage.setItem("avalux-steps-tr1", "{nope")],
    ["storage cannot be read", () => {
      vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
        throw new Error("blocked");
      });
    }],
  ])("leaves the copy as it is when %s, and writes nothing", (_name, arrange) => {
    arrange();
    const write = vi.spyOn(Storage.prototype, "setItem");
    const copy = own();
    expect(takeInStored("tr1", copy, null)).toEqual({ questionIds: [], unsettled: [] });
    expect(copy).toEqual(own());
    expect(write).not.toHaveBeenCalled();
  });

  it("keeps its own sender when the stored one is unusable", () => {
    store({ senderId: "nope", answers: { q1: entry("1", 20), q2: entry("2", 30) } });
    const copy = own();
    takeInStored("tr1", copy, null);
    expect(copy.senderId).toBe(task.senderId);
    expect(copy.answers.q2.text).toBe("2");
  });
});
