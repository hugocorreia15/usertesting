import { describe, expect, it } from "vitest";
import { answerState, numberAnswerText, reportedQuestions, answersWithoutQuestion, type ReportedResult } from "../answer-state";
import type { TaskQuestion, TaskQuestionAnswer } from "@/types";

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

describe("reportedQuestions", () => {
  const question = (id: string, sort_order: number, extra: Partial<TaskQuestion> = {}): TaskQuestion => ({
    id,
    task_id: "task-1",
    sort_order,
    question_text: `Meter ${sort_order}`,
    question_type: "number",
    options: null,
    rating_min: null,
    rating_max: null,
    created_at: "",
    answer_timing: "during",
    ...extra,
  });
  const given = (question_id: string): TaskQuestionAnswer => ({ ...answer, id: `a-${question_id}`, question_id });
  const result = (over: Partial<ReportedResult> = {}): ReportedResult => ({
    completion_status: "success",
    during_question_ids: null,
    template_tasks: { task_questions: [] },
    task_question_answers: [],
    ...over,
  });

  it("reports a listed question without an answer as blank", () => {
    const tr = result({
      during_question_ids: ["q1"],
      template_tasks: { task_questions: [question("q1", 1)] },
    });
    expect(reportedQuestions(tr)).toEqual([{ question: question("q1", 1), answer: null }]);
  });

  it("keeps an archived question that was listed", () => {
    const archived = question("q1", 1, { archived_at: "2026-12-14T10:00:00Z" });
    const tr = result({ during_question_ids: ["q1"], template_tasks: { task_questions: [archived] } });
    expect(reportedQuestions(tr).map((r) => r.question.id)).toEqual(["q1"]);
  });

  it("does not report a question added after the session", () => {
    const tr = result({
      during_question_ids: ["q1"],
      template_tasks: { task_questions: [question("q1", 1), question("q2", 2)] },
    });
    expect(reportedQuestions(tr).map((r) => r.question.id)).toEqual(["q1"]);
  });

  it("ignores a listed id whose question is not loaded", () => {
    const tr = result({ during_question_ids: ["gone"], template_tasks: { task_questions: [question("q1", 1)] } });
    expect(reportedQuestions(tr)).toEqual([]);
  });

  it("reports a question once when it is listed and answered", () => {
    const a = given("q1");
    const tr = result({
      during_question_ids: ["q1"],
      template_tasks: { task_questions: [question("q1", 1)] },
      task_question_answers: [a],
    });
    expect(reportedQuestions(tr)).toEqual([{ question: question("q1", 1), answer: a }]);
  });

  it("reports an answered question that is not in the list", () => {
    const a = given("q2");
    const tr = result({
      during_question_ids: ["q1"],
      template_tasks: { task_questions: [question("q1", 1), question("q2", 2)] },
      task_question_answers: [a],
    });
    expect(reportedQuestions(tr).map((r) => [r.question.id, r.answer?.id ?? null])).toEqual([
      ["q1", null],
      ["q2", "a-q2"],
    ]);
  });

  it("sorts by sort_order", () => {
    const tr = result({
      during_question_ids: ["q2", "q1"],
      template_tasks: { task_questions: [question("q2", 2), question("q1", 1)] },
    });
    expect(reportedQuestions(tr).map((r) => r.question.id)).toEqual(["q1", "q2"]);
  });

  it("puts the older of two questions with the same sort_order first", () => {
    const archived = question("q-old", 5, { archived_at: "2026-12-14T10:00:00Z", created_at: "2026-12-01T00:00:00Z" });
    const later = question("q-new", 5, { created_at: "2026-12-02T00:00:00Z" });
    const tr = result({
      during_question_ids: ["q-old", "q-new"],
      template_tasks: { task_questions: [later, archived] },
    });
    expect(reportedQuestions(tr).map((r) => r.question.id)).toEqual(["q-old", "q-new"]);
  });

  it("ignores the list when the task was skipped, and keeps given answers", () => {
    const a = given("q2");
    const tr = result({
      completion_status: "skipped",
      during_question_ids: ["q1"],
      template_tasks: { task_questions: [question("q1", 1), question("q2", 2)] },
      task_question_answers: [a],
    });
    expect(reportedQuestions(tr).map((r) => r.question.id)).toEqual(["q2"]);
  });

  it("copes with a result that has no questions, answers or list", () => {
    expect(reportedQuestions({ completion_status: null })).toEqual([]);
  });
});

describe("answersWithoutQuestion", () => {
  it("returns only the answers whose question is not loaded", () => {
    const loaded: TaskQuestion = {
      id: "q1",
      task_id: "task-1",
      sort_order: 1,
      question_text: "Meter 1",
      question_type: "number",
      options: null,
      rating_min: null,
      rating_max: null,
      created_at: "",
    };
    const orphan: TaskQuestionAnswer = { ...answer, id: "orphan", question_id: "missing" };
    const kept: TaskQuestionAnswer = { ...answer, id: "kept", question_id: "q1" };
    const tr: ReportedResult = {
      completion_status: null,
      template_tasks: { task_questions: [loaded] },
      task_question_answers: [kept, orphan],
    };
    expect(answersWithoutQuestion(tr).map((a) => a.id)).toEqual(["orphan"]);
  });
});
