import { useCallback, useEffect, useReducer, useRef } from "react";

import { supabase } from "@/lib/supabase";
import {
  clearLocalTask,
  loadLocalTask,
  saveLocalTask,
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
  /** question id -> lastAt of the entries that existed when the reset was noticed */
  snapshot: Record<string, number>;
}

interface Batch {
  rows: DuringAnswerRow[];
  failed: boolean;
  /** Rows the server took, or refused for good (deleted question). */
  settled: DuringAnswerRow[];
  dropped: DuringAnswerRow[];
}

async function upsertRows(rows: DuringAnswerRow[]): Promise<string | null | "ok"> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error("timeout"));
    }, TIMEOUT_MS);
  });
  try {
    const request = supabase
      .from("task_question_answers")
      .upsert(rows, { onConflict: "task_result_id,question_id" })
      .abortSignal(controller.signal);
    // Raced because a stalled connection may never reject on abort by itself.
    const { error } = (await Promise.race([request, timedOut])) as {
      error: { code?: string } | null;
    };
    return error ? (error.code ?? null) : "ok";
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function sendBatch(rows: DuringAnswerRow[]): Promise<Batch> {
  const result = await upsertRows(rows);
  if (result === "ok") return { rows, failed: false, settled: rows, dropped: [] };
  if (result !== FK_VIOLATION) return { rows, failed: true, settled: [], dropped: [] };

  // One deleted question refuses the whole upsert, so find which rows it is.
  const settled: DuringAnswerRow[] = [];
  const dropped: DuringAnswerRow[] = [];
  for (const row of rows) {
    const one = await upsertRows([row]);
    if (one === "ok") settled.push(row);
    else if (one === FK_VIOLATION) {
      console.warn(`during-task answer dropped: question ${row.question_id} no longer exists`);
      settled.push(row);
      dropped.push(row);
    } else return { rows, failed: true, settled, dropped };
  }
  return { rows, failed: false, settled, dropped };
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
}): {
  values: Record<string, StepValue>;
  setAnswer: (questionId: string, value: StepValue) => void;
  flush: () => void;
  status: "saved" | "saving" | "offline";
  hasUnsent: boolean;
} {
  const { taskResults, activeTaskResultId } = input;
  const [, redraw] = useReducer((n: number) => n + 1, 0);

  const tasks = useRef(new Map<string, LocalTask>());
  const loaded = useRef(new Set<string>());
  const pendingResets = useRef(new Map<string, PendingReset>());
  const inFlight = useRef(false);
  const failed = useRef(false);
  const alive = useRef(false);
  const debounce = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const retry = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const latest = useRef({ taskResults, activeTaskResultId });
  latest.current = { taskResults, activeTaskResultId };
  const lastValues = useRef<Record<string, StepValue>>({});

  // Read storage before the first render so a reload shows its values at once.
  const ids = [...taskResults.map((t) => t.id), ...(activeTaskResultId ? [activeTaskResultId] : [])];
  for (const id of ids) {
    if (loaded.current.has(id)) continue;
    loaded.current.add(id);
    const stored = loadLocalTask(id);
    if (stored) tasks.current.set(id, stored);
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

  /** Applies finished resets and removes closed tasks that are fully sent. */
  const settle = (): boolean => {
    let changed = false;
    for (const [id, pending] of pendingResets.current) {
      const task = tasks.current.get(id);
      if (!task) {
        pendingResets.current.delete(id);
        continue;
      }
      const waiting = Object.entries(pending.snapshot).some(([q, lastAt]) => {
        const a = task.answers[q];
        return a && a.lastAt === lastAt && !a.sent;
      });
      if (waiting) continue;
      // Only what existed at that moment goes; a later tap is a new answer.
      for (const [q, lastAt] of Object.entries(pending.snapshot)) {
        if (task.answers[q]?.lastAt === lastAt) delete task.answers[q];
      }
      task.resetAt = pending.resetAt;
      pendingResets.current.delete(id);
      saveLocalTask(id, task);
      changed = true;
    }
    for (const tr of latest.current.taskResults) {
      const task = tasks.current.get(tr.id);
      if (!task || pendingResets.current.has(tr.id)) continue;
      const empty = Object.keys(task.answers).length === 0;
      const allSent = Object.values(task.answers).every((a) => a.sent);
      if ((tr.completion_status !== null && allSent) || empty) {
        tasks.current.delete(tr.id);
        clearLocalTask(tr.id);
        changed = true;
      }
    }
    return changed;
  };

  const attempt = useCallback(function attempt(): void {
    if (inFlight.current) return;
    clearTimeout(debounce.current);
    clearTimeout(retry.current);
    const now = Date.now();
    const rows: DuringAnswerRow[] = [];
    for (const [id, task] of tasks.current) rows.push(...unsentRows(id, task, now));
    if (rows.length === 0) {
      failed.current = false;
      if (settle()) redraw();
      return;
    }

    inFlight.current = true;
    redraw();
    void sendBatch(rows).then((batch) => {
      inFlight.current = false;
      for (const row of batch.settled) {
        const task = tasks.current.get(row.task_result_id);
        const entry = task?.answers[row.question_id];
        // A tap during the request changed lastAt, and that value is still unsent.
        if (!task || !entry || entry.lastAt !== Date.parse(row.last_changed_at)) continue;
        if (batch.dropped.includes(row)) delete task.answers[row.question_id];
        else entry.sent = true;
        saveLocalTask(row.task_result_id, task);
      }
      failed.current = batch.failed;
      settle();
      redraw();
      if (!alive.current) return;
      if (batch.failed) retry.current = setTimeout(attempt, RETRY_MS);
      else if (unsentCount() > 0) attempt();
    });
  }, []);

  // Notice resets and closed tasks whenever a poll brings new data.
  useEffect(() => {
    let changed = false;
    for (const tr of taskResults) {
      const task = tasks.current.get(tr.id);
      const resetAt = tr.reset_at ?? null;
      if (!task || task.resetAt === resetAt) continue;
      if (pendingResets.current.get(tr.id)?.resetAt === resetAt) continue;
      const snapshot: Record<string, number> = {};
      for (const [q, a] of Object.entries(task.answers)) snapshot[q] = a.lastAt;
      pendingResets.current.set(tr.id, { resetAt, snapshot });
      changed = true;
    }
    if (settle()) changed = true;
    if (changed) {
      redraw();
      attempt();
    }
  }, [taskResults]);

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
    return () => {
      alive.current = false;
      clearTimeout(debounce.current);
      clearTimeout(retry.current);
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
      const task = tasks.current.get(taskResultId) ?? {
        resetAt: polledResetAt(taskResultId),
        answers: {},
      };
      const existing = task.answers[questionId];
      const shown = existing ?? serverValue(taskResultId, questionId) ?? EMPTY;
      if (shown.text === value.text && shown.notUnderstood === value.notUnderstood) return;

      // Strictly rising, so two taps in one millisecond still count as two.
      const now = Math.max(Date.now(), (existing?.lastAt ?? 0) + 1);
      task.answers[questionId] = {
        text: value.text,
        notUnderstood: value.notUnderstood,
        firstAt: existing?.firstAt ?? now,
        lastAt: now,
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
