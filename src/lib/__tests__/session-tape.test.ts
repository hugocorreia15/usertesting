import { describe, expect, it } from "vitest";
import { buildTape, describeTape, type TapeTask } from "../session-tape";
import { ranAt, shortDay } from "../session-date";

const at = (...seconds: (number | null)[]) => seconds.map((s) => ({ timestamp_seconds: s }));
const task = (over: Partial<TapeTask>): TapeTask => ({
  sort_order: 0,
  time_seconds: null,
  completion_status: "success",
  error_logs: [],
  hesitation_logs: [],
  ...over,
});

describe("buildTape", () => {
  it("lays the tasks end to end in the order they were run", () => {
    const tape = buildTape([
      task({ sort_order: 1, time_seconds: 60, error_logs: at(30) }),
      task({ sort_order: 0, time_seconds: 40, hesitation_logs: at(10) }),
    ]);
    expect(tape.marks).toEqual([
      { at: 10, kind: "hesitation" },
      { at: 70, kind: "error" },
    ]);
  });

  it("stretches a task to a mark logged after its measured time", () => {
    const tape = buildTape([
      task({ sort_order: 0, time_seconds: 10, error_logs: at(50) }),
      task({ sort_order: 1, time_seconds: 50, error_logs: at(50) }),
    ]);
    expect(tape.marks.map((m) => m.at)).toEqual([50, 100]);
  });

  it("counts marks without a time and draws none of them", () => {
    const untimed = buildTape([
      task({ time_seconds: 0, error_logs: at(0, 0), hesitation_logs: at(null) }),
    ]);
    expect(untimed.marks).toEqual([]);
    expect(untimed).toMatchObject({ errors: 2, hesitations: 1, unplaced: 3 });
    expect(describeTape(untimed)).toBe("2 errors, 1 hesitation logged (3 without a time)");
  });

  it("keeps a mark at second zero of a task that was timed", () => {
    const tape = buildTape([task({ time_seconds: 20, error_logs: at(0) })]);
    expect(tape.marks).toEqual([{ at: 0, kind: "error" }]);
  });

  it("says nothing was logged for a session that has not run", () => {
    const tape = buildTape([task({ completion_status: null })]);
    expect(tape).toMatchObject({ marks: [], unplaced: 0, closed: 0, tasks: 1, sus: null });
    expect(describeTape(tape)).toBe("No errors or hesitations logged");
    expect(buildTape([]).next).toBeNull();
  });

  it("names the first task without an outcome", () => {
    const tape = buildTape([
      task({ sort_order: 0 }),
      task({ sort_order: 2, completion_status: null, template_tasks: { name: "Pay" } }),
      task({ sort_order: 1, completion_status: "skipped" }),
    ]);
    expect(tape.closed).toBe(2);
    expect(tape.next).toEqual({ number: 3, name: "Pay" });
  });
});

describe("the day a session ran", () => {
  const now = new Date(2026, 11, 15, 0, 30);

  it("is the day it started, and none before it ran", () => {
    expect(ranAt({ started_at: null, completed_at: null })).toBeNull();
    expect(ranAt({ started_at: "2026-12-14T10:00:00Z", completed_at: "2026-12-15T10:00:00Z" }))
      .toEqual(new Date("2026-12-14T10:00:00Z"));
  });

  it("is said by the calendar, not by hours gone by", () => {
    expect(shortDay(new Date(2026, 11, 15, 0, 5), now)).toBe("Today");
    expect(shortDay(new Date(2026, 11, 14, 23, 55), now)).toBe("Yesterday");
    expect(shortDay(new Date(2026, 11, 3), now)).toBe("3 Dec");
    expect(shortDay(new Date(2025, 11, 3), now)).toBe("3 Dec 2025");
  });
});
