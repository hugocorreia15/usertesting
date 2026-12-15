import { describe, expect, it } from "vitest";
import { answerState, numberAnswerText, reportedQuestions, answersWithoutQuestion, fieldsToCorrect, type ReportedResult } from "../answer-state";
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

  it("sorts the listed during-task questions in list order, the screen's order", () => {
    const tr = result({
      during_question_ids: ["q2", "q1"],
      template_tasks: { task_questions: [question("q1", 1), question("q2", 2)] },
    });
    expect(reportedQuestions(tr).map((r) => r.question.id)).toEqual(["q2", "q1"]);
  });

  it("puts during-task questions first, the listed ones, then other answered ones, then end questions", () => {
    const end = question("end", 0, { answer_timing: "after", question_type: "open" });
    const tr = result({
      during_question_ids: ["l2", "l1"],
      template_tasks: {
        task_questions: [end, question("other", 1), question("l1", 5), question("l2", 6)],
      },
      task_question_answers: [given("end"), given("other")],
    });
    expect(reportedQuestions(tr).map((r) => r.question.id)).toEqual(["l2", "l1", "other", "end"]);
  });

  it("sorts the rest by sort_order", () => {
    const tr = result({
      template_tasks: { task_questions: [question("b", 2), question("a", 1)] },
      task_question_answers: [given("a"), given("b")],
    });
    expect(reportedQuestions(tr).map((r) => r.question.id)).toEqual(["a", "b"]);
  });

  it("puts an archived question first when two share a sort_order and a time", () => {
    // Fields added together share created_at; the editor then renumbers the
    // active ones, so a removed field ties with the one that took its place.
    const at = "2026-12-01T00:00:00Z";
    const live = question("z-live", 5, { created_at: at });
    const gone1 = question("m-gone", 5, { created_at: at, archived_at: "2026-12-14T10:00:00Z" });
    const gone2 = question("a-gone", 5, { created_at: at, archived_at: "2026-12-14T10:00:00Z" });
    const tr = result({
      template_tasks: { task_questions: [live, gone1, gone2] },
      task_question_answers: [given("z-live"), given("m-gone"), given("a-gone")],
    });
    const ids = reportedQuestions(tr).map((r) => r.question.id);
    expect(ids[2]).toBe("z-live");
    expect(ids.slice(0, 2).sort()).toEqual(["a-gone", "m-gone"]);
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

describe("fieldsToCorrect", () => {
  const q = (id: string, sort_order: number, extra: Partial<TaskQuestion> = {}): TaskQuestion => ({
    id,
    task_id: "task-1",
    sort_order,
    question_text: id,
    question_type: "number",
    options: null,
    rating_min: null,
    rating_max: null,
    created_at: "",
    answer_timing: "during",
    ...extra,
  });
  const a = (question_id: string): TaskQuestionAnswer => ({ ...answer, id: `a-${question_id}`, question_id });
  const ids = (tr: ReportedResult) => fieldsToCorrect(tr).map((r) => r.question.id);

  it("offers the active during-task questions when there is no stored list, whatever the status", () => {
    for (const completion_status of [null, "success", "skipped"]) {
      const tr: ReportedResult = {
        completion_status,
        during_question_ids: null,
        template_tasks: {
          task_questions: [q("m1", 1), q("m2", 2), q("gone", 3, { archived_at: "x" }), q("end", 4, { answer_timing: "after" })],
        },
        task_question_answers: [],
      };
      expect(ids(tr)).toEqual(["m1", "m2"]);
    }
  });

  it("offers the stored list and what was answered, and not a field added later", () => {
    const tr: ReportedResult = {
      completion_status: "success",
      during_question_ids: ["m1", "gone"],
      template_tasks: { task_questions: [q("m1", 1), q("gone", 2, { archived_at: "x" }), q("late", 3), q("odd", 4)] },
      task_question_answers: [a("odd")],
    };
    expect(ids(tr)).toEqual(["m1", "gone", "odd"]);
  });

  it("still offers the stored list of a skipped task", () => {
    const tr: ReportedResult = {
      completion_status: "skipped",
      during_question_ids: ["m1"],
      template_tasks: { task_questions: [q("m1", 1)] },
      task_question_answers: [],
    };
    expect(ids(tr)).toEqual(["m1"]);
  });

  it("gives the answer with its question", () => {
    const tr: ReportedResult = {
      completion_status: null,
      template_tasks: { task_questions: [q("m1", 1)] },
      task_question_answers: [a("m1")],
    };
    expect(fieldsToCorrect(tr)[0].answer?.id).toBe("a-m1");
  });
});
