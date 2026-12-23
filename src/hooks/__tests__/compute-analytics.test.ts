import { describe, it, expect } from "vitest";
import { computeAnalytics } from "../use-analytics";
import { computeSessionAverages } from "@/lib/metrics";
import type { TemplateWithRelations, TestSessionWithRelations } from "@/types";

const tasks = [
  { id: "find", name: "Find a book", sort_order: 0, is_practice: false, optimal_time_seconds: 10, optimal_actions: null },
  { id: "pay", name: "Pay", sort_order: 1, is_practice: false, optimal_time_seconds: null, optimal_actions: null },
];
const template = {
  template_tasks: tasks,
  template_error_types: [],
  template_questions: [],
} as unknown as TemplateWithRelations;

const result = (taskId: string, time: number | null, status: string) => ({
  task_id: taskId,
  time_seconds: time,
  completion_status: status,
  action_count: 4,
  error_count: 0,
  hesitation_count: 0,
  seq_rating: 5,
  error_logs: [],
  hesitation_logs: [],
  template_tasks: tasks.find((t) => t.id === taskId),
});
const session = (...task_results: ReturnType<typeof result>[]) =>
  ({ task_results, sus_answers: [] }) as unknown as TestSessionWithRelations;

describe("time in the analytics of a study", () => {
  it("a clock that was never started does not lower the average", () => {
    const data = computeAnalytics(template, [
      session(result("find", 20, "success")),
      session(result("find", 0, "success")),
      session(result("find", null, "success")),
    ]);
    expect(data.summary.avgTaskTime).toBe(20);
    expect(data.timeEfficiency[0].avgTime).toBe(20);
  });

  it("a skipped task has no time either", () => {
    const data = computeAnalytics(template, [
      session(result("find", 20, "success"), result("pay", 3, "skipped")),
    ]);
    expect(data.summary.avgTaskTime).toBe(20);
  });

  it("agrees with the session page about the same session", () => {
    const one = session(result("find", 12, "success"), result("pay", 0, "failure"));
    const page = computeSessionAverages(one.task_results as never);
    expect(computeAnalytics(template, [one]).summary.avgTaskTime).toBe(page.avgTime);
  });

  it("says that nothing was timed instead of zero seconds", () => {
    expect(computeAnalytics(template, [session(result("find", 0, "success"))]).summary.avgTaskTime).toBeNull();
  });

  it("still counts the actions of a task without a time", () => {
    expect(computeAnalytics(template, [session(result("find", null, "success"))]).timeEfficiency[0].avgActions).toBe(4);
  });
});

describe("questionnaires in the analytics of a study", () => {
  it("has none for a template and sessions without the fields", () => {
    expect(computeAnalytics(template, [session(result("find", 20, "success"))]).questionnaires).toEqual([]);
  });

  it("summarizes what the template asks over the sessions", () => {
    const asking = { ...template, instruments: ["sus", "nasa_tlx"] } as TemplateWithRelations;
    const answered = {
      ...session(result("find", 20, "success")),
      instrument_answers: [1, 2, 3, 4, 5, 6].map((n) => ({ instrument: "nasa_tlx", item_number: n, score: 40 })),
    } as unknown as TestSessionWithRelations;
    const [row] = computeAnalytics(asking, [answered]).questionnaires;
    expect(row).toMatchObject({ key: "nasa_tlx", n: 1, mean: 40 });
  });
});
