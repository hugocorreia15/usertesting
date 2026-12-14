import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearLocalTask,
  loadLocalTask,
  saveLocalTask,
  unsentRows,
  type LocalTask,
} from "../during-answers-store";

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

const task: LocalTask = {
  resetAt: null,
  answers: {
    q1: { text: "1½", notUnderstood: false, firstAt: 1000, lastAt: 2000, sent: false },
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
        answers: {
          sent: { text: "5", notUnderstood: false, firstAt: 1, lastAt: 1, sent: true },
          half: { text: "1½", notUnderstood: false, firstAt: 1000, lastAt: 2000, sent: false },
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
        answers: {
          zero: { text: "0", notUnderstood: false, firstAt: 1, lastAt: 1, sent: false },
          empty: { text: "", notUnderstood: false, firstAt: 1, lastAt: 2, sent: false },
          unsure: { text: "", notUnderstood: true, firstAt: 1, lastAt: 3, sent: false },
        },
      },
      9,
    );
    const by = Object.fromEntries(rows.map((r) => [r.question_id, r]));
    expect(by.zero).toMatchObject({ answer_text: "0", number_value: 0 });
    expect(by.empty).toMatchObject({ answer_text: null, number_value: null, not_understood: false });
    expect(by.unsure).toMatchObject({ number_value: null, not_understood: true });
  });
});
