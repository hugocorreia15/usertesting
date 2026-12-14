/**
 * The device's own copy of the numbers a participant entered during a task.
 *
 * Every tap is written here before anything is sent, so a reload or a lost
 * connection mid-task loses nothing. One entry per task result; it is removed
 * once the task is closed and every answer in it has been sent.
 */

import { numberValue } from "./number-answer";

export interface LocalAnswer {
  text: string;
  notUnderstood: boolean;
  /** Epoch ms of the first recorded value. Never changes afterwards. */
  firstAt: number;
  /** Epoch ms of the latest change; the hook compares it to see what was sent. */
  lastAt: number;
  sent: boolean;
}

export interface LocalTask {
  /** The `reset_at` this copy belongs to, null when the task was never reset. */
  resetAt: string | null;
  answers: Record<string, LocalAnswer>;
}

export interface DuringAnswerRow {
  task_result_id: string;
  question_id: string;
  answer_text: string | null;
  number_value: number | null;
  not_understood: boolean;
  first_answered_at: string;
  last_changed_at: string;
  received_at: string;
}

const keyFor = (taskResultId: string) => `avalux-steps-${taskResultId}`;

/** Used only for the keys whose storage call threw (private mode, quota). */
const memory = new Map<string, LocalTask>();

function isLocalTask(value: unknown): value is LocalTask {
  if (typeof value !== "object" || value === null) return false;
  const v = value as { resetAt?: unknown; answers?: unknown };
  return (
    (v.resetAt === null || typeof v.resetAt === "string") &&
    typeof v.answers === "object" &&
    v.answers !== null
  );
}

export function loadLocalTask(taskResultId: string): LocalTask | null {
  let raw: string | null;
  try {
    raw = localStorage.getItem(keyFor(taskResultId));
  } catch {
    return memory.get(taskResultId) ?? null;
  }
  if (raw === null) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return isLocalTask(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function saveLocalTask(taskResultId: string, task: LocalTask): void {
  try {
    localStorage.setItem(keyFor(taskResultId), JSON.stringify(task));
    memory.delete(taskResultId);
  } catch {
    memory.set(taskResultId, task);
  }
}

export function clearLocalTask(taskResultId: string): void {
  memory.delete(taskResultId);
  try {
    localStorage.removeItem(keyFor(taskResultId));
  } catch {
    /* nothing stored that we could remove */
  }
}

/** The rows to send for a task: every answer not yet marked sent. */
export function unsentRows(
  taskResultId: string,
  task: LocalTask,
  now: number,
): DuringAnswerRow[] {
  const receivedAt = new Date(now).toISOString();
  return Object.entries(task.answers)
    .filter(([, a]) => !a.sent)
    .map(([questionId, a]) => ({
      task_result_id: taskResultId,
      question_id: questionId,
      answer_text: a.text === "" ? null : a.text,
      // The table forbids a number next to "not understood".
      number_value: a.notUnderstood ? null : numberValue(a.text),
      not_understood: a.notUnderstood,
      first_answered_at: new Date(a.firstAt).toISOString(),
      last_changed_at: new Date(a.lastAt).toISOString(),
      received_at: receivedAt,
    }));
}
