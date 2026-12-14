/**
 * The questions of a task that are answered during it, and those answered
 * after it, each in the order they are asked.
 *
 * Archived questions are dropped first, as everywhere that runs a protocol.
 * A question with no answer_timing is an older row, so it is answered after.
 */
import type { AnswerTiming } from "@/types";
import { activeOnly } from "./active-protocol";

export interface TimedQuestion {
  sort_order: number;
  answer_timing?: AnswerTiming;
  archived_at?: string | null;
}

function inOrder<T extends TimedQuestion>(
  questions: readonly T[] | null | undefined,
  timing: AnswerTiming,
): T[] {
  return activeOnly(questions)
    .filter((q) => (q.answer_timing ?? "after") === timing)
    .sort((a, b) => a.sort_order - b.sort_order);
}

export function duringQuestions<T extends TimedQuestion>(questions: readonly T[] | null | undefined): T[] {
  return inOrder(questions, "during");
}

export function afterQuestions<T extends TimedQuestion>(questions: readonly T[] | null | undefined): T[] {
  return inOrder(questions, "after");
}
