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
  /** Made when this copy is created; the database compares order per sender. */
  senderId: string;
  /** The highest `lastAt` handed out for this task, so the order only rises. */
  lastOrder: number;
  answers: Record<string, LocalAnswer>;
}

export interface DuringAnswerRow {
  task_result_id: string;
  question_id: string;
  answer_text: string | null;
  number_value: number | null;
  not_understood: boolean;
  sender_id: string;
  sender_order: number;
  first_answered_at: string;
  last_changed_at: string;
  received_at: string;
}

const keyFor = (taskResultId: string) => `avalux-steps-${taskResultId}`;

/** Used only for the keys whose storage call threw (private mode, quota). */
const memory = new Map<string, LocalTask>();

/** A v4 UUID. `crypto.randomUUID` is missing on plain http, e.g. a dev server on the LAN. */
export function newSenderId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export function newLocalTask(resetAt: string | null): LocalTask {
  return { resetAt, senderId: newSenderId(), lastOrder: 0, answers: {} };
}

function isLocalAnswer(value: unknown): value is LocalAnswer {
  if (typeof value !== "object" || value === null) return false;
  const a = value as Record<string, unknown>;
  return (
    typeof a.text === "string" &&
    typeof a.notUnderstood === "boolean" &&
    Number.isFinite(a.firstAt) &&
    Number.isFinite(a.lastAt) &&
    typeof a.sent === "boolean"
  );
}

/** Keeps the good entries of a stored task and fills in what older copies lack. */
function readTask(value: unknown): { task: LocalTask; upgraded: boolean } | null {
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>;
  if (typeof v.answers !== "object" || v.answers === null) return null;
  if (v.resetAt !== null && typeof v.resetAt !== "string") return null;

  const answers: Record<string, LocalAnswer> = {};
  for (const [q, a] of Object.entries(v.answers)) if (isLocalAnswer(a)) answers[q] = a;
  const highest = Math.max(0, ...Object.values(answers).map((a) => a.lastAt));
  const hasSender = typeof v.senderId === "string" && v.senderId !== "";
  const hasOrder = typeof v.lastOrder === "number" && Number.isFinite(v.lastOrder);
  return {
    task: {
      resetAt: v.resetAt as string | null,
      senderId: hasSender ? (v.senderId as string) : newSenderId(),
      lastOrder: Math.max(hasOrder ? (v.lastOrder as number) : 0, highest),
      answers,
    },
    upgraded: !hasSender || !hasOrder,
  };
}

export function loadLocalTask(taskResultId: string): LocalTask | null {
  // Memory is newer than storage: it holds what storage refused to take.
  const remembered = memory.get(taskResultId);
  if (remembered) return remembered;
  let raw: string | null;
  try {
    raw = localStorage.getItem(keyFor(taskResultId));
  } catch {
    return null;
  }
  if (raw === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  const read = readTask(parsed);
  if (!read) return null;
  if (read.upgraded) saveLocalTask(taskResultId, read.task);
  return read.task;
}

export function saveLocalTask(taskResultId: string, task: LocalTask): void {
  try {
    localStorage.setItem(keyFor(taskResultId), JSON.stringify(task));
    memory.delete(taskResultId);
  } catch {
    memory.set(taskResultId, task);
    // A stale copy left in storage must not come back after a reload.
    try {
      localStorage.removeItem(keyFor(taskResultId));
    } catch {
      /* storage is unusable; memory is all there is */
    }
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
      sender_id: task.senderId,
      sender_order: a.lastAt,
      first_answered_at: new Date(a.firstAt).toISOString(),
      last_changed_at: new Date(a.lastAt).toISOString(),
      received_at: receivedAt,
    }));
}
