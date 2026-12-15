/**
 * What a participant's answer to one question amounts to.
 *
 * "not_understood" is the participant's own choice and wins over any value.
 * An empty text or an empty list is not a value: a cleared field is blank,
 * not answered.
 */
import type { TaskQuestion, TaskQuestionAnswer } from "@/types";

export type AnswerState = "answered" | "not_understood" | "blank";

export function answerState(answer: TaskQuestionAnswer | null | undefined): AnswerState {
  if (!answer) return "blank";
  if (answer.not_understood) return "not_understood";
  const hasValue =
    !!answer.answer_text?.trim() ||
    (answer.selected_options?.length ?? 0) > 0 ||
    answer.rating_value != null ||
    !!answer.media_url ||
    answer.number_value != null;
  return hasValue ? "answered" : "blank";
}

/** The text a cockpit or export shows for a number answer. */
export function numberAnswerText(answer: TaskQuestionAnswer | null | undefined): string {
  if (answer?.not_understood) return "Didn't catch it";
  const text = answer?.answer_text;
  if (text?.trim()) return text;
  if (answer?.number_value != null) return String(answer.number_value);
  return "Blank";
}

/** The part of a task result that reports read, so tests need not build the rest. */
export interface ReportedResult {
  completion_status: string | null;
  during_question_ids?: string[] | null;
  template_tasks?: { task_questions?: TaskQuestion[] | null } | null;
  task_question_answers?: TaskQuestionAnswer[] | null;
}

export interface ReportedQuestion {
  question: TaskQuestion;
  answer: TaskQuestionAnswer | null;
}

/**
 * Question order. The editor renumbers the active questions and leaves an
 * archived one at its old number, so two can tie: the older one comes first,
 * which is where it was asked.
 */
function byOrder(a: TaskQuestion, b: TaskQuestion): number {
  return (
    a.sort_order - b.sort_order ||
    (a.created_at ?? "").localeCompare(b.created_at ?? "") ||
    a.id.localeCompare(b.id)
  );
}

/**
 * The questions a report shows for one task result, with each answer, in
 * question order.
 *
 * Archived questions stay: the participant answered them, or was shown them
 * and left them blank. A blank is certain only for a question listed in
 * during_question_ids, so a field added to the template later is not
 * reported. A skipped task has no list, so only given answers count.
 * Unlike duringQuestions, which builds a protocol, this drops nothing.
 */
export function reportedQuestions(tr: ReportedResult): ReportedQuestion[] {
  const questions = tr.template_tasks?.task_questions ?? [];
  const answers = new Map<string, TaskQuestionAnswer>();
  for (const a of tr.task_question_answers ?? []) answers.set(a.question_id, a);
  const listed = new Set(tr.completion_status === "skipped" ? [] : (tr.during_question_ids ?? []));

  return questions
    .filter((q) => answers.has(q.id) || listed.has(q.id))
    .sort(byOrder)
    .map((question) => ({ question, answer: answers.get(question.id) ?? null }));
}

/** Answers whose question is not loaded. A report must still show them. */
export function answersWithoutQuestion(tr: ReportedResult): TaskQuestionAnswer[] {
  const known = new Set((tr.template_tasks?.task_questions ?? []).map((q) => q.id));
  return (tr.task_question_answers ?? []).filter((a) => !known.has(a.question_id));
}
