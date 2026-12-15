import { useCallback, useEffect, useReducer, useRef } from "react";

import { supabase } from "@/lib/supabase";
import {
  clearLocalTask,
  loadLocalTask,
  newLocalTask,
  saveLocalTask,
  takeInStored,
  unsentRows,
  type DuringAnswerRow,
  type LocalTask,
} from "@/lib/during-answers-store";
import type { ParticipantLiveTaskResult } from "@/lib/participant-live";

export interface StepValue {
  text: string;
  notUnderstood: boolean;
}

const DEBOUNCE_MS = 400;
const RETRY_MS = 5000;
/** A request that never settles must not block sending for good. */
const TIMEOUT_MS = 15000;
/** Postgres foreign_key_violation: the question was deleted from the template. */
const FK_VIOLATION = "23503";

const EMPTY: StepValue = { text: "", notUnderstood: false };

interface PendingReset {
  resetAt: string | null;
  /** question id -> order of the entries still unsent when the reset was noticed */
  snapshot: Record<string, number>;
  /** Bumped to invalidate a read that is open; its result is then ignored. */
  token: number;
  readOpen: boolean;
  readRetry: ReturnType<typeof setTimeout> | undefined;
}

interface Batch {
  failed: boolean;
  /** Rows the server took, or refused for good (deleted question). */
  settled: DuringAnswerRow[];
  dropped: DuringAnswerRow[];
}

type Outcome = { kind: "ok" } | { kind: "refused" } | { kind: "failed" };

/**
 * The one request of this page that may be open. Module-level so that a view
 * closed and opened again waits for it instead of racing it.
 */
let inFlight: Promise<void> | null = null;

async function upsertRows(rows: DuringAnswerRow[]): Promise<Outcome> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error("timeout"));
    }, TIMEOUT_MS);
  });
  try {
    // Stamped here so each request carries the clock of its own sending.
    const receivedAt = new Date().toISOString();
    const request = supabase
      .from("task_question_answers")
      .upsert(
        rows.map((r) => ({ ...r, received_at: receivedAt })),
        { onConflict: "task_result_id,question_id" },
      )
      .abortSignal(controller.signal);
    // Raced because a stalled connection may never reject on abort by itself.
    const { error } = (await Promise.race([request, timedOut])) as {
      error: { code?: string } | null;
    };
    if (!error) return { kind: "ok" };
    return error.code === FK_VIOLATION ? { kind: "refused" } : { kind: "failed" };
  } catch {
    return { kind: "failed" };
  } finally {
    clearTimeout(timer);
  }
}

async function sendBatch(rows: DuringAnswerRow[]): Promise<Batch> {
  const all = await upsertRows(rows);
  if (all.kind === "ok") return { failed: false, settled: rows, dropped: [] };
  if (all.kind === "failed") return { failed: true, settled: [], dropped: [] };

  // One deleted question refuses the whole upsert, so find which rows it is.
  const settled: DuringAnswerRow[] = [];
  const dropped: DuringAnswerRow[] = [];
  for (const row of rows) {
    const one = await upsertRows([row]);
    if (one.kind === "failed") return { failed: true, settled, dropped };
    settled.push(row);
    if (one.kind === "refused") {
      console.warn(`during-task answer dropped: question ${row.question_id} no longer exists`);
      dropped.push(row);
    }
  }
  return { failed: false, settled, dropped };
}

function sameValues(a: Record<string, StepValue>, b: Record<string, StepValue>): boolean {
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  return keys.every(
    (k) => b[k] && a[k].text === b[k].text && a[k].notUnderstood === b[k].notUnderstood,
  );
}

/**
 * The participant's during-task numbers: a local copy written on every tap,
 * and the sending of it. Lives in the participant view rather than in the
 * fields so sending continues after the fields close.
 */
export function useDuringAnswers(input: {
  taskResults: ParticipantLiveTaskResult[];
  activeTaskResultId: string | null;
  /** Reads the session again; rejects if that fails. Called after a reset. */
  refresh: () => Promise<void>;
  /** An answer was refused because its field no longer exists. */
  onQuestionGone?: () => void;
}): {
  values: Record<string, StepValue>;
  setAnswer: (questionId: string, value: StepValue) => void;
  flush: () => void;
  status: "saved" | "saving" | "offline";
  hasUnsent: boolean;
} {
  const { taskResults, activeTaskResultId, refresh, onQuestionGone } = input;
  const [, redraw] = useReducer((n: number) => n + 1, 0);

  const tasks = useRef(new Map<string, LocalTask>());
  const loaded = useRef(new Set<string>());
  const pendingResets = useRef(new Map<string, PendingReset>());
  const waiting = useRef(false);
  const failed = useRef(false);
  const alive = useRef(false);
  /** Set when a stored copy with unsent answers was loaded, so it is sent once. */
  const freshUnsent = useRef(false);
  const debounce = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const retry = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const latest = useRef({ taskResults, activeTaskResultId, refresh, onQuestionGone });
  latest.current = { taskResults, activeTaskResultId, refresh, onQuestionGone };
  const lastValues = useRef<Record<string, StepValue>>({});

  // Read storage before the first render so a reload shows its values at once.
  // The session may load later than this hook, so new ids can appear on any render.
  const ids = [...taskResults.map((t) => t.id), ...(activeTaskResultId ? [activeTaskResultId] : [])];
  for (const id of ids) {
    if (loaded.current.has(id)) continue;
    loaded.current.add(id);
    const stored = loadLocalTask(id);
    if (!stored) continue;
    tasks.current.set(id, stored);
    if (Object.values(stored.answers).some((a) => !a.sent)) freshUnsent.current = true;
  }

  const polledResetAt = (taskResultId: string): string | null =>
    latest.current.taskResults.find((t) => t.id === taskResultId)?.reset_at ?? null;

  const unsentCount = () => {
    let n = 0;
    for (const task of tasks.current.values()) {
      for (const a of Object.values(task.answers)) if (!a.sent) n++;
    }
    return n;
  };

  /**
   * Takes in what another tab of this device stored, before this one writes.
   * A value only the server can settle goes the way of a reset: sent if it was
   * not, then the session is read again, then it is discarded. So a refused or
   * overtaken one does not stay on screen as saved.
   */
  const takeIn = (id: string, task: LocalTask) => {
    const pending = pendingResets.current.get(id);
    const knownReset = pending ? pending.resetAt : task.resetAt;
    const { questionIds, unsettled } = takeInStored(id, task, knownReset);
    if (unsettled.length > 0) {
      const orders = Object.fromEntries(unsettled.map((q) => [q, task.answers[q].order]));
      if (pending) {
        // A read that is open does not cover these, so it has to run again.
        clearTimeout(pending.readRetry);
        Object.assign(pending.snapshot, orders);
        pending.token++;
        pending.readOpen = false;
      } else {
        pendingResets.current.set(id, {
          resetAt: knownReset,
          snapshot: orders,
          token: 0,
          readOpen: false,
          readRetry: undefined,
        });
        // So that a reload before it is done starts the reset again.
        task.resetAt = null;
      }
    }
    if (unsettled.length > 0 || questionIds.some((q) => !task.answers[q].sent)) {
      clearTimeout(debounce.current);
      debounce.current = setTimeout(attempt, DEBOUNCE_MS);
    }
  };

  /**
   * Moves resets on. An entry changed since the reset was noticed stays. When
   * every other entry is sent, the session is read again and only then are they
   * discarded, so an accepted answer never leaves the screen and a refused one
   * never stays. Polls and their identity play no part.
   */
  const driveResets = (): boolean => {
    if (!alive.current) return false;
    let changed = false;
    for (const [id, pending] of pendingResets.current) {
      const task = tasks.current.get(id);
      if (!task) {
        clearTimeout(pending.readRetry);
        pendingResets.current.delete(id);
        continue;
      }
      takeIn(id, task);
      for (const [q, order] of Object.entries(pending.snapshot)) {
        if (task.answers[q]?.order !== order) delete pending.snapshot[q];
      }
      if (Object.keys(pending.snapshot).length === 0) {
        task.resetAt = pending.resetAt;
        clearTimeout(pending.readRetry);
        pendingResets.current.delete(id);
        saveLocalTask(id, task);
        changed = true;
        continue;
      }
      const unsent = Object.keys(pending.snapshot).some((q) => !task.answers[q].sent);
      if (unsent || pending.readOpen) continue;

      clearTimeout(pending.readRetry);
      pending.readOpen = true;
      const token = ++pending.token;
      const stale = () => !alive.current || pending.token !== token || pendingResets.current.get(id) !== pending;
      void latest.current.refresh().then(
        () => {
          if (stale()) return;
          const current = tasks.current.get(id);
          if (current) takeIn(id, current);
          if (stale()) return;
          pending.readOpen = false;
          if (!current) return;
          for (const [q, order] of Object.entries(pending.snapshot)) {
            if (current.answers[q]?.order === order) delete current.answers[q];
          }
          current.resetAt = pending.resetAt;
          pendingResets.current.delete(id);
          saveLocalTask(id, current);
          settleClosed();
          redraw();
        },
        () => {
          if (stale()) return;
          pending.readOpen = false;
          pending.readRetry = setTimeout(driveResets, RETRY_MS);
        },
      );
    }
    return changed;
  };

  /** Removes a closed task once everything in it is sent. */
  const settleClosed = (): boolean => {
    let changed = false;
    for (const tr of latest.current.taskResults) {
      const task = tasks.current.get(tr.id);
      const done = () =>
        !!task && !pendingResets.current.has(tr.id) && Object.values(task.answers).every((a) => a.sent);
      if (!task || tr.completion_status === null || !done()) continue;
      // Another tab may have stored an answer that is not sent yet.
      takeIn(tr.id, task);
      if (!done()) continue;
      tasks.current.delete(tr.id);
      clearLocalTask(tr.id);
      changed = true;
    }
    return changed;
  };

  const attempt = useCallback(function attempt(): void {
    if (!alive.current) return;
    if (inFlight) {
      // Another request (maybe from a closed view of this page) must end first.
      if (!waiting.current) {
        waiting.current = true;
        void inFlight.then(() => {
          waiting.current = false;
          attempt();
        });
      }
      return;
    }
    clearTimeout(debounce.current);
    clearTimeout(retry.current);
    const now = Date.now();
    const rows: DuringAnswerRow[] = [];
    for (const [id, task] of tasks.current) rows.push(...unsentRows(id, task, now));
    if (rows.length === 0) {
      failed.current = false;
      // Both have to run, whatever the first one finds.
      const reset = driveResets();
      const settled = settleClosed();
      if (reset || settled) redraw();
      return;
    }

    const request: Promise<void> = sendBatch(rows).then((batch) => {
      inFlight = null;
      // A closed view must not touch storage: a new one owns it now.
      if (!alive.current) return;
      for (const id of new Set(batch.settled.map((row) => row.task_result_id))) {
        const task = tasks.current.get(id);
        if (task) takeIn(id, task);
      }
      for (const row of batch.settled) {
        const task = tasks.current.get(row.task_result_id);
        const entry = task?.answers[row.question_id];
        // A tap during the request changed order, and that value is still unsent.
        if (!task || !entry || entry.order !== row.sender_order) continue;
        if (batch.dropped.includes(row)) delete task.answers[row.question_id];
        else entry.sent = true;
        saveLocalTask(row.task_result_id, task);
      }
      if (batch.dropped.length > 0) latest.current.onQuestionGone?.();
      failed.current = batch.failed;
      driveResets();
      settleClosed();
      redraw();
      if (batch.failed) retry.current = setTimeout(attempt, RETRY_MS);
      else if (unsentCount() > 0) attempt();
    });
    inFlight = request;
    redraw();
  }, []);

  // Notice resets and closed tasks whenever a poll brings new data.
  useEffect(() => {
    let changed = false;
    for (const tr of taskResults) {
      const task = tasks.current.get(tr.id);
      const resetAt = tr.reset_at ?? null;
      if (!task || task.resetAt === resetAt) continue;
      if (pendingResets.current.get(tr.id)?.resetAt === resetAt) continue;
      // What was sent is stale at once; what was not is sent first.
      const snapshot: Record<string, number> = {};
      for (const [q, a] of Object.entries(task.answers)) {
        if (a.sent) delete task.answers[q];
        else snapshot[q] = a.order;
      }
      const replaced = pendingResets.current.get(tr.id);
      if (replaced) {
        // A second reset replaces the first; the first read's result is ignored.
        clearTimeout(replaced.readRetry);
        replaced.token++;
      }
      pendingResets.current.set(tr.id, {
        resetAt,
        snapshot,
        token: 0,
        readOpen: false,
        readRetry: undefined,
      });
      takeIn(tr.id, task);
      saveLocalTask(tr.id, task);
      changed = true;
    }
    if (driveResets()) changed = true;
    if (settleClosed()) changed = true;
    if (changed) redraw();
    if (changed || freshUnsent.current) {
      freshUnsent.current = false;
      attempt();
    }
  }, [taskResults, activeTaskResultId, attempt]);

  useEffect(() => {
    alive.current = true;
    const onHidden = () => {
      if (document.visibilityState === "hidden") attempt();
    };
    const onNow = () => attempt();
    document.addEventListener("visibilitychange", onHidden);
    window.addEventListener("pagehide", onNow);
    window.addEventListener("online", onNow);
    attempt();
    // A read cut short by a closed view starts again when the view returns.
    if (driveResets()) redraw();
    return () => {
      alive.current = false;
      clearTimeout(debounce.current);
      clearTimeout(retry.current);
      for (const pending of pendingResets.current.values()) {
        clearTimeout(pending.readRetry);
        pending.token++;
        pending.readOpen = false;
      }
      document.removeEventListener("visibilitychange", onHidden);
      window.removeEventListener("pagehide", onNow);
      window.removeEventListener("online", onNow);
    };
  }, [attempt]);

  const serverValue = (taskResultId: string, questionId: string): StepValue | null => {
    const row = latest.current.taskResults
      .find((t) => t.id === taskResultId)
      ?.task_question_answers.find((a) => a.question_id === questionId);
    if (!row) return null;
    if (row.first_answered_at == null && row.number_value == null && !row.not_understood) return null;
    return { text: row.answer_text ?? "", notUnderstood: row.not_understood ?? false };
  };

  const setAnswer = useCallback(
    (questionId: string, value: StepValue) => {
      const taskResultId = latest.current.activeTaskResultId;
      if (!taskResultId) return;
      const task = tasks.current.get(taskResultId) ?? newLocalTask(polledResetAt(taskResultId));
      // What the participant sees: the local entry, else the last value shown,
      // which may be newer than the polled data a discard has just made current.
      const shown = task.answers[questionId] ?? lastValues.current[questionId] ?? EMPTY;
      if (shown.text === value.text && shown.notUnderstood === value.notUnderstood) return;

      // After the check above, so a key that changes nothing here leaves another
      // tab's value alone, and before the order is raised.
      takeIn(taskResultId, task);
      const existing = task.answers[questionId];

      // The database refuses a write whose order is not higher, so the order
      // must rise for the whole task, also when the clock goes back.
      const now = Date.now();
      // Two tabs of one device share the sender and can write at the same time, so
      // the order follows the clock and is only raised past the last one when needed.
      const order = Math.max(now, task.lastOrder + 1);
      task.lastOrder = order;
      task.answers[questionId] = {
        text: value.text,
        notUnderstood: value.notUnderstood,
        firstAt: existing?.firstAt ?? now,
        lastAt: now,
        order,
        sent: false,
      };
      tasks.current.set(taskResultId, task);
      saveLocalTask(taskResultId, task);
      redraw();
      clearTimeout(debounce.current);
      debounce.current = setTimeout(attempt, DEBOUNCE_MS);
    },
    [attempt],
  );

  const flush = useCallback(() => attempt(), [attempt]);

  const next: Record<string, StepValue> = {};
  if (activeTaskResultId) {
    const active = taskResults.find((t) => t.id === activeTaskResultId);
    for (const a of active?.task_question_answers ?? []) {
      const server = serverValue(activeTaskResultId, a.question_id);
      if (server) next[a.question_id] = server;
    }
    for (const [q, a] of Object.entries(tasks.current.get(activeTaskResultId)?.answers ?? {})) {
      next[q] = { text: a.text, notUnderstood: a.notUnderstood };
    }
  }
  // Polls bring a new array every time; keep the same object unless a value changed.
  if (!sameValues(lastValues.current, next)) lastValues.current = next;
  const values = lastValues.current;

  const unsent = unsentCount() > 0;
  const status = unsent ? (failed.current ? "offline" : "saving") : "saved";
  return { values, setAnswer, flush, status, hasUnsent: unsent };
}
