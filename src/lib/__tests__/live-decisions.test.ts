import { describe, expect, it, vi } from "vitest";
import { duringIdsOnClose, duringIdsOnSkip, fieldsNotOnScreen, runReset, saveAnswers, timeToSave } from "../live-decisions";
import { numberAnswerColumns } from "../number-answer";

describe("duringIdsOnClose", () => {
  it("writes the current fields on a first close", () => {
    expect(duringIdsOnClose(true, ["a", "b"], null)).toEqual(["a", "b"]);
  });
  it("writes the stored list on a second close, whatever the template says now", () => {
    expect(duringIdsOnClose(true, ["a", "c"], ["a", "b"])).toEqual(["a", "b"]);
  });
  it("leaves the column alone when the panel does not apply", () => {
    expect(duringIdsOnClose(false, [], null)).toBeUndefined();
  });
});

describe("duringIdsOnSkip", () => {
  it("clears the list when the panel applies, and otherwise leaves it", () => {
    expect(duringIdsOnSkip(true)).toBeNull();
    expect(duringIdsOnSkip(false)).toBeUndefined();
  });
});

describe("fieldsNotOnScreen", () => {
  it("is only true while blocked and the task is still open", () => {
    expect(fieldsNotOnScreen(true, null)).toBe(true);
    expect(fieldsNotOnScreen(true, "success")).toBe(false);
    expect(fieldsNotOnScreen(false, null)).toBe(false);
  });
});

describe("runReset", () => {
  it("reports a failure with the toast text and says it failed", async () => {
    const error = vi.fn();
    expect(await runReset(() => Promise.reject(new Error("x")), { error })).toBe(false);
    expect(error).toHaveBeenCalledWith("The task was not fully reset. Try again.");
  });
  it("is quiet on success", async () => {
    const error = vi.fn();
    expect(await runReset(() => Promise.resolve(), { error })).toBe(true);
    expect(error).not.toHaveBeenCalled();
  });
});

describe("saveAnswers", () => {
  it("stops at the first failure, says so, and reports it", async () => {
    const error = vi.fn();
    const save = vi.fn().mockResolvedValueOnce(1).mockRejectedValueOnce(new Error("x"));
    expect(await saveAnswers([1, 2, 3], save, { error })).toBe(false);
    expect(save).toHaveBeenCalledTimes(2);
    expect(error).toHaveBeenCalledWith("The answers were not saved. Try again.");
  });
  it("is true when every answer was saved", async () => {
    expect(await saveAnswers([1, 2], () => Promise.resolve(), { error: vi.fn() })).toBe(true);
  });
});

describe("numberAnswerColumns", () => {
  it("always sets all three columns", () => {
    expect(numberAnswerColumns("1,5", false)).toEqual({ answer_text: "1½", number_value: 1.5, not_understood: false });
    expect(numberAnswerColumns("0", false)).toEqual({ answer_text: "0", number_value: 0, not_understood: false });
    expect(numberAnswerColumns("", true)).toEqual({ answer_text: null, number_value: null, not_understood: true });
    expect(numberAnswerColumns("", false)).toEqual({ answer_text: null, number_value: null, not_understood: false });
  });
  it("lets 'didn't catch it' win over leftover text", () => {
    expect(numberAnswerColumns("2", true).number_value).toBeNull();
  });
});

describe("timeToSave", () => {
  it("leaves the time blank when the clock never ran", () => {
    expect(timeToSave(0)).toBeNull();
  });
  it("rounds to a tenth", () => {
    expect(timeToSave(12.3456)).toBe(12.3);
  });
  it("never rounds a measured time down to nothing", () => {
    expect(timeToSave(0.02)).toBe(0.1);
  });
});
