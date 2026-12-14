import { describe, expect, it } from "vitest";
import { taskQuestionChanged } from "@/hooks/use-templates";

const base = {
  question_text: "Meter 1",
  question_type: "number" as const,
  options: null,
  rating_min: null,
  rating_max: null,
  answer_timing: "during" as const,
  sort_order: 0,
};

describe("taskQuestionChanged", () => {
  it("is true when only the timing differs", () => {
    expect(taskQuestionChanged(base, { ...base, answer_timing: "after" })).toBe(true);
  });

  it("is false when only the order differs", () => {
    // Rows carry sort_order; spreading keeps the literal check out of the way.
    const moved = { ...base, sort_order: 4 };
    expect(taskQuestionChanged(base, moved)).toBe(false);
  });

  it("reads a missing timing as at the end, so an old template saves unchanged", () => {
    const { answer_timing: _omit, ...old } = base;
    expect(taskQuestionChanged({ ...old, question_type: "open" }, { ...old, question_type: "open", answer_timing: "after" })).toBe(false);
    expect(taskQuestionChanged({ ...old, question_type: "open" }, { ...old, question_type: "open" })).toBe(false);
  });

  it("is true when the wording differs", () => {
    expect(taskQuestionChanged(base, { ...base, question_text: "Meter 2" })).toBe(true);
  });
});
