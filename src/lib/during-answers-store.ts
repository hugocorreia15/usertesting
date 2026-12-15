/**
 * The device's own copy of the numbers a participant entered during a task.
 *
 * Every tap is written here before anything is sent, so a reload or a lost
 * connection mid-task loses nothing. One entry per task result; it is removed
 * once the task is closed and every answer in it has been sent.
 *
 * Two tabs of one device write the same entry, each from its own copy, so a copy
 * takes in what the other tab stored before it writes (takeInStored).
 */

import { numberValue } from "./number-answer";

export interface LocalAnswer {
  text: string;
  notUnderstood: boolean;
  /** Epoch ms of the first recorded value. Never changes afterwards. */
  firstAt: number;
  /** Epoch ms of the latest change, as the device's clock showed it. */
  lastAt: number;
  /**
   * The device's time of the latest change in ms, raised by one when needed so
   * that it always rises within the task, also after the clock steps back. A
   * time and not a counter, so that two tabs agree on which change is newer.
   * The hook compares it to see what was sent.
   */
  order: number;
  sent: boolean;
}

export interface LocalTask {
  /** The `reset_at` this copy belongs to, null when the task was never reset. */
  resetAt: string | null;
  /** Made when this copy is created; the database compares order per sender. */
  senderId: string;
  /** The last `order` handed out for this task, so the order only rises. */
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

const UUID_FORM = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/**
 * The end of year 9999. Later years are written as "+010000-01-01", and Postgres
 * refuses that form although it can store the year itself.
 */
const MAX_TIME = 253402300799999;

const validTime = (x: unknown): x is number =>
  typeof x === "number" && Number.isFinite(x) && x >= 0 && x <= MAX_TIME;
const validOrder = (x: unknown): x is number =>
  typeof x === "number" && Number.isSafeInteger(x) && x >= 1;

/** An entry without a usable order is still good: the order is given on load. */
function isUsableAnswer(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const a = value as Record<string, unknown>;
  return (
    typeof a.text === "string" &&
    typeof a.notUnderstood === "boolean" &&
    validTime(a.firstAt) &&
    validTime(a.lastAt) &&
    typeof a.sent === "boolean"
  );
}

interface ReadTask {
  task: LocalTask;
  /** Something was missing or bad, so the task differs from what is stored. */
  upgraded: boolean;
  /** Whether the sender is the stored one, not one made just now. */
  hasSender: boolean;
}

/** Keeps the good entries of a stored task and fills in what older copies lack. */
function readTask(value: unknown): ReadTask | null {
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>;
  if (typeof v.answers !== "object" || v.answers === null) return null;
  if (v.resetAt !== null && typeof v.resetAt !== "string") return null;

  const answers: Record<string, LocalAnswer> = {};
  let upgraded = false;
  let highest = 0;
  for (const [q, a] of Object.entries(v.answers)) {
    if (!isUsableAnswer(a)) {
      upgraded = true;
      continue;
    }
    const entry = a as LocalAnswer;
    answers[q] = entry;
    if (validOrder(entry.order)) highest = Math.max(highest, entry.order);
  }
  // Without a usable lastOrder the old sender could restart low and be refused
  // silently, so it starts over under a new sender.
  const hasSender =
    typeof v.senderId === "string" && UUID_FORM.test(v.senderId) && validOrder(v.lastOrder);
  let lastOrder = validOrder(v.lastOrder) ? v.lastOrder : 0;
  if (lastOrder < highest) lastOrder = highest;
  for (const entry of Object.values(answers)) {
    if (validOrder(entry.order)) continue;
    entry.order = ++lastOrder;
    upgraded = true;
  }
  if (!hasSender || lastOrder !== v.lastOrder) upgraded = true;
  return {
    task: {
      resetAt: v.resetAt as string | null,
      senderId: hasSender ? (v.senderId as string) : newSenderId(),
      lastOrder,
      answers,
    },
    upgraded,
    hasSender,
  };
}

/** What storage holds for a task now. Writes nothing. */
function readStored(taskResultId: string): ReadTask | null {
  try {
    const raw = localStorage.getItem(keyFor(taskResultId));
    return raw === null ? null : readTask(JSON.parse(raw));
  } catch {
    return null; // unusable storage, or a corrupt entry
  }
}

export function loadLocalTask(taskResultId: string): LocalTask | null {
  // Memory is newer than storage: it holds what storage refused to take.
  const remembered = memory.get(taskResultId);
  if (remembered) return remembered;
  const read = readStored(taskResultId);
  if (!read) return null;
  if (read.upgraded) saveLocalTask(taskResultId, read.task);
  return read.task;
}

/** Null is a task never reset, which is earlier than any reset. */
function isEarlierReset(a: string | null, b: string | null): boolean {
  if (a === b || b === null) return false;
  return a === null || Date.parse(a) < Date.parse(b);
}

export interface TakenIn {
  /** The questions whose answer was taken in. */
  questionIds: string[];
  /**
   * Questions whose value in this copy only the server can settle: taken in from
   * a tab that had not seen the last reset, or no longer held by the other tab,
   * which sent a newer value and then left it to the server.
   */
  unsettled: string[];
}

/**
 * Takes in what another tab of this device stored for the task since this copy
 * was last written. Call it before every write or clear, and before `lastOrder`
 * is raised: a field this copy does not have is taken in only if its order is
 * higher than that. One this copy had and discarded is not, so a reset cannot be
 * undone here.
 *
 * `knownReset` is the latest reset this copy knows of. What a tab that had not
 * seen it has sent already is left out, since the server either refused it or
 * shows it itself. Except where this copy has an older value for the field, which
 * would otherwise stay on screen as the saved one.
 */
export function takeInStored(
  taskResultId: string,
  task: LocalTask,
  knownReset: string | null,
): TakenIn {
  const stored = readStored(taskResultId);
  if (!stored) return { questionIds: [], unsettled: [] };
  const beforeReset = isEarlierReset(stored.task.resetAt, knownReset);
  const since = task.lastOrder;
  const questionIds: string[] = [];
  // Every tab takes in the other's entries before it writes, so one that is
  // missing from a newer copy was given up there.
  const givenUp =
    stored.task.lastOrder > since
      ? Object.keys(task.answers).filter((q) => !stored.task.answers[q])
      : [];
  for (const [q, entry] of Object.entries(stored.task.answers)) {
    const own = task.answers[q];
    if (entry.order <= (own ? own.order : since)) continue;
    if (beforeReset && entry.sent && !own) continue;
    // The first time stays the first, whichever tab it was typed in.
    const firstAt =
      own && stored.task.resetAt === knownReset ? Math.min(own.firstAt, entry.firstAt) : entry.firstAt;
    task.answers[q] = { ...entry, firstAt };
    questionIds.push(q);
  }
  task.lastOrder = Math.max(since, stored.task.lastOrder);
  // One sender for both tabs: the database compares order only within a sender.
  if (stored.hasSender) task.senderId = stored.task.senderId;
  return { questionIds, unsettled: beforeReset ? [...givenUp, ...questionIds] : givenUp };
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
      sender_order: a.order,
      first_answered_at: new Date(a.firstAt).toISOString(),
      last_changed_at: new Date(a.lastAt).toISOString(),
      received_at: receivedAt,
    }));
}
