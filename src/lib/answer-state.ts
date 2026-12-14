/**
 * What a participant's answer to one question amounts to.
 *
 * "not_understood" is the participant's own choice and wins over any value.
 * An empty text or an empty list is not a value: a cleared field is blank,
 * not answered.
 */
import type { TaskQuestionAnswer } from "@/types";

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
