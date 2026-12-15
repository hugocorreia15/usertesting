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
 * Report order: during-task questions first, the listed ones in list order
 * (the order they were on screen), then any other during-task ones, then the
 * end questions. Within the rest, by sort_order, and an archived question
 * before the one that took its number: the editor renumbers the active ones
 * and leaves a removed field at its old number.
 */
function reportOrder(listed: readonly string[]): (a: TaskQuestion, b: TaskQuestion) => number {
  const position = new Map(listed.map((id, i) => [id, i]));
  const group = (q: TaskQuestion) =>
    position.has(q.id) ? 0 : q.answer_timing === "during" ? 1 : 2;
  return (a, b) => {
    const ga = group(a);
    const gb = group(b);
    if (ga !== gb) return ga - gb;
    if (ga === 0) return position.get(a.id)! - position.get(b.id)!;
    return (
      a.sort_order - b.sort_order ||
      Number(!a.archived_at) - Number(!b.archived_at) ||
      (a.created_at ?? "").localeCompare(b.created_at ?? "") ||
      a.id.localeCompare(b.id)
    );
  };
}

/**
 * The questions a report shows for one task result, with each answer.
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
  const list = tr.completion_status === "skipped" ? [] : (tr.during_question_ids ?? []);
  const listed = new Set(list);

  return questions
    .filter((q) => answers.has(q.id) || listed.has(q.id))
    .sort(reportOrder(list))
    .map((question) => ({ question, answer: answers.get(question.id) ?? null }));
}

/**
 * The during-task fields the evaluator can correct on the edit page.
 *
 * Not the same as what a report shows: a field the participant left blank has
 * no answer row, and a task with no stored list (a direct session, or one
 * never closed in the cockpit) has nothing to list, so it offers the
 * active during-task questions whatever its status. A stored list is used
 * as it is, also for a skipped task.
 */
export function fieldsToCorrect(tr: ReportedResult): ReportedQuestion[] {
  const questions = tr.template_tasks?.task_questions ?? [];
  const answers = new Map<string, TaskQuestionAnswer>();
  for (const a of tr.task_question_answers ?? []) answers.set(a.question_id, a);
  const list = tr.during_question_ids ?? null;
  const listed = new Set(list ?? []);

  return questions
    .filter((q) => {
      if (q.answer_timing !== "during") return false;
      if (answers.has(q.id)) return true;
      return list ? listed.has(q.id) : !q.archived_at;
    })
    .sort(reportOrder(list ?? []))
    .map((question) => ({ question, answer: answers.get(question.id) ?? null }));
}

/** Answers whose question is not loaded. A report must still show them. */
export function answersWithoutQuestion(tr: ReportedResult): TaskQuestionAnswer[] {
  const known = new Set((tr.template_tasks?.task_questions ?? []).map((q) => q.id));
  return (tr.task_question_answers ?? []).filter((a) => !known.has(a.question_id));
}
