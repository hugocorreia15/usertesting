import { describe, expect, it } from "vitest";
import { answerState, numberAnswerText } from "../answer-state";
import type { TaskQuestionAnswer } from "@/types";

const answer: TaskQuestionAnswer = {
  id: "answer-1",
  task_result_id: "result-1",
  question_id: "question-1",
  answer_text: null,
  selected_options: null,
  rating_value: null,
  media_url: null,
  created_at: "2026-12-14T10:00:00Z",
};

describe("answerState", () => {
  it("is answered when a number is present, zero included", () => {
    expect(answerState({ ...answer, answer_text: "0", number_value: 0 })).toBe("answered");
  });

  it("is not_understood when the participant said so", () => {
    expect(answerState({ ...answer, not_understood: true })).toBe("not_understood");
  });

  it("gives not_understood precedence over a value", () => {
    expect(answerState({ ...answer, answer_text: "1", not_understood: true })).toBe("not_understood");
  });

  it("is blank when every value is null", () => {
    expect(answerState({ ...answer })).toBe("blank");
  });

  it("is blank for a whitespace-only text or an empty options array", () => {
    expect(answerState({ ...answer, answer_text: "   " })).toBe("blank");
    expect(answerState({ ...answer, selected_options: [] })).toBe("blank");
  });

  it("is answered for a rating of zero", () => {
    expect(answerState({ ...answer, rating_value: 0 })).toBe("answered");
  });

  it("is answered for a non-empty choice", () => {
    expect(answerState({ ...answer, selected_options: ["Yes"] })).toBe("answered");
  });

  it("is answered for a media url", () => {
    expect(answerState({ ...answer, media_url: "https://example.test/clip.mp4" })).toBe("answered");
  });

  it("is blank when there is no answer at all", () => {
    expect(answerState(undefined)).toBe("blank");
    expect(answerState(null)).toBe("blank");
  });
});

describe("numberAnswerText", () => {
  it("returns the tapped text", () => {
    expect(numberAnswerText({ ...answer, answer_text: "1½", number_value: 1.5 })).toBe("1½");
  });

  it("returns the number as text when only number_value is present", () => {
    expect(numberAnswerText({ ...answer, number_value: 2 })).toBe("2");
  });

  it("says so when the participant did not understand", () => {
    expect(numberAnswerText({ ...answer, not_understood: true })).toBe("Didn't catch it");
  });

  it("says blank when there is nothing", () => {
    expect(numberAnswerText(undefined)).toBe("Blank");
  });
});
