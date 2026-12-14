// Two-way live-session gate, evaluator side: in join-code mode the
// participant answers each completed task's questions on their own
// device; the evaluator must not advance while answers are pending.
// Derived from persisted state so both clients can reload mid-session.

import type { AnswerTiming } from "@/types";
import { afterQuestions } from "./answer-timing";

type MaybeArchived = { id?: string; archived_at?: string | null; answer_timing?: AnswerTiming };
type AnswerRef = { question_id?: string };

/**
 * Whether a task's questions still have one without an answer.
 *
 * Shared by the evaluator's gate and the participant's own "do I have
 * something to answer" check, because the two used to count differently. The
 * participant is shown only the questions still in the protocol, while the
 * evaluator counted every question including archived ones (migration 063
 * keeps a reworded question's original as an archived row). A task with one
 * reworded question then had two questions to the evaluator and one to the
 * participant, and the evaluator waited forever for an answer to a question
 * nobody could be shown.
 *
 * Questions answered during the task never count: they are filled in while
 * it runs, so the evaluator must not wait on them once it is closed, and an
 * answer to one must not stand in for a missing end-of-task answer.
 *
 * Matching by question id rather than comparing counts also stops an answer
 * to an archived question being taken as an answer to the current one.
 */
export function hasUnansweredQuestions(
  questions: readonly unknown[] | null | undefined,
  answers: readonly unknown[] | null | undefined,
): boolean {
  const all = (questions ?? []) as (MaybeArchived & { sort_order: number })[];
  const active = afterQuestions(all);
  if (active.length === 0) return false;

  const duringIds = new Set(
    all.filter((q) => q.answer_timing === "during" && q.id).map((q) => q.id),
  );
  const counted = ((answers ?? []) as AnswerRef[]).filter(
    (a) => !a.question_id || !duringIds.has(a.question_id),
  );
  const answered = new Set(counted.map((a) => a.question_id).filter(Boolean));
  // Rows without ids are counted rather than matched, so a caller that
  // selected no ids still gets the old count-based answer instead of a false
  // "everything is pending".
  if (active.some((q) => !q.id) || answered.size === 0) {
    return counted.length < active.length;
  }
  return active.some((q) => !answered.has(q.id as string));
}

export interface GatingSession {
  join_code: string | null;
  task_results?:
    | {
        completion_status: string | null;
        template_tasks?: { task_questions?: unknown[] | null } | null;
        task_question_answers?: unknown[] | null;
      }[]
    | null;
}

export function participantStillAnswering(
  session: GatingSession | null | undefined,
): boolean {
  if (!session?.join_code) return false;
  return (session.task_results ?? []).some((tr) => {
    if (!tr.completion_status) return false;
    return hasUnansweredQuestions(
      tr.template_tasks?.task_questions,
      tr.task_question_answers,
    );
  });
}
