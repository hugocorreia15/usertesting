import { describe, expect, it } from "vitest";
import { afterQuestions, duringQuestions } from "../answer-timing";

const questions = [
  { id: "c", sort_order: 3, answer_timing: "during" as const },
  { id: "a", sort_order: 1 },
  { id: "d", sort_order: 2, answer_timing: "during" as const, archived_at: "2026-09-30T10:00:00Z" },
  { id: "b", sort_order: 0, answer_timing: "after" as const },
];

describe("duringQuestions", () => {
  it("keeps only the questions answered during the task, in sort order", () => {
    expect(duringQuestions(questions).map((q) => q.id)).toEqual(["c"]);
  });

  it("drops archived questions", () => {
    expect(duringQuestions(questions).some((q) => q.id === "d")).toBe(false);
  });

  it("returns a new array and leaves its input in order", () => {
    const input = [...questions];
    const result = duringQuestions(input);
    expect(result).not.toBe(input);
    expect(input.map((q) => q.id)).toEqual(["c", "a", "d", "b"]);
  });

  it("copes with nothing at all", () => {
    expect(duringQuestions(null)).toEqual([]);
    expect(duringQuestions(undefined)).toEqual([]);
  });
});

describe("afterQuestions", () => {
  it("treats a question without answer_timing as after", () => {
    expect(afterQuestions(questions).map((q) => q.id)).toEqual(["b", "a"]);
  });

  it("drops archived questions and sorts by sort_order", () => {
    const after = afterQuestions([
      { id: "x", sort_order: 5 },
      { id: "y", sort_order: 2, archived_at: "2026-09-30T10:00:00Z" },
      { id: "z", sort_order: 1 },
    ]);
    expect(after.map((q) => q.id)).toEqual(["z", "x"]);
  });

  it("returns a new array and leaves its input in order", () => {
    const input = [...questions];
    const result = afterQuestions(input);
    expect(result).not.toBe(input);
    expect(input.map((q) => q.id)).toEqual(["c", "a", "d", "b"]);
  });

  it("copes with nothing at all", () => {
    expect(afterQuestions(null)).toEqual([]);
    expect(afterQuestions(undefined)).toEqual([]);
  });
});
