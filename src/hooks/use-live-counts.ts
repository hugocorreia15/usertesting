import { useCallback, useRef, useState } from "react";

/** What the counters read of a task: the parts of its result that hold events. */
export interface CountedTask {
  id: string;
  action_count: number | null;
  error_logs: readonly { id: string; error_type_id: string | null }[];
  hesitation_logs: readonly { id: string }[];
}

interface Press {
  press: number;
  /** The row it became in the log, once the server has answered. */
  id?: string;
  /** Taken back by the evaluator; the server may still be sending its log. */
  undone?: boolean;
}

interface Local {
  key: string;
  errors: (Press & { type: string })[];
  hesitations: Press[];
  /** Logs cleared by a reset that the server may still be sending. */
  removed: readonly string[];
  /** Actions counted on this page; null while the saved number stands. */
  actions: number | null;
}

const NO_TYPE = "none";

function storedActions(key: string): number | null {
  try {
    const raw = localStorage.getItem(key);
    const n = raw === null ? NaN : Number(raw);
    return Number.isInteger(n) && n >= 0 ? n : null;
  } catch {
    return null;
  }
}

const fresh = (key: string): Local => ({
  key,
  errors: [],
  hesitations: [],
  removed: [],
  actions: storedActions(key),
});

/** Logs on the server, plus presses made here that it has not sent back yet. */
function merge<S extends { id: string }, P extends Press>(
  server: readonly S[],
  presses: readonly P[],
  removed: readonly string[],
) {
  const known = new Set(server.map((l) => l.id));
  const undone = new Set(presses.flatMap((p) => (p.undone && p.id ? p.id : [])));
  return {
    logs: server.filter((l) => !removed.includes(l.id) && !undone.has(l.id)),
    presses: presses.filter((p) => !p.undone && !(p.id && known.has(p.id))),
  };
}

/**
 * The counters of the live cockpit for one task.
 *
 * There is one rule: entering a task, whether by opening the page, by going on
 * or by stepping back, shows what is already recorded for it, and only a reset
 * starts it again. The counters used to live in the page alone, so leaving it
 * in the middle of a task, or stepping back, set them to zero while the log
 * kept every event, and the result saved afterwards disagreed with its own log.
 *
 * Errors and hesitations are counted from the log. Actions have no log, so the
 * number is kept in the browser under `key` until the task is saved.
 */
export function useLiveCounts(task: CountedTask | undefined, key: string) {
  const [stored, setLocal] = useState<Local>(() => fresh(key));
  let local = stored;
  if (stored.key !== key) {
    local = fresh(key);
    setLocal(local);
  }
  const nextPress = useRef(0);

  const errors = merge(task?.error_logs ?? [], local.errors, local.removed);
  const hesitations = merge(task?.hesitation_logs ?? [], local.hesitations, local.removed);
  const errorCounts: Record<string, number> = {};
  for (const type of [
    ...errors.logs.map((l) => l.error_type_id ?? NO_TYPE),
    ...errors.presses.map((p) => p.type),
  ]) {
    errorCounts[type] = (errorCounts[type] ?? 0) + 1;
  }
  const actionCount = local.actions ?? task?.action_count ?? 0;

  const setActions = (n: number) => {
    setLocal((l) => ({ ...l, actions: n }));
    try {
      localStorage.setItem(key, String(n));
    } catch {
      /* storage full or unavailable: the number still holds on this page */
    }
  };
  const forget = () => {
    try {
      localStorage.removeItem(key);
    } catch {
      /* nothing was stored */
    }
  };

  const addError = (type: string) => {
    const press = nextPress.current++;
    setLocal((l) => ({ ...l, errors: [...l.errors, { press, type }] }));
    return press;
  };
  const addHesitation = () => {
    const press = nextPress.current++;
    setLocal((l) => ({ ...l, hesitations: [...l.hesitations, { press }] }));
    return press;
  };
  const change = useCallback((press: number, to: Partial<Press>) => {
    const mark = <P extends Press>(p: P) => (p.press === press ? { ...p, ...to } : p);
    setLocal((l) => ({ ...l, errors: l.errors.map(mark), hesitations: l.hesitations.map(mark) }));
  }, []);
  /** The press is in the log now, so it is not counted a second time. */
  const logged = useCallback((press: number, id: string) => change(press, { id }), [change]);
  /** Stops counting at once, also while the press is still on its way to the log. */
  const undo = useCallback((press: number) => change(press, { undone: true }), [change]);
  /** It could not be taken back, so it counts again. */
  const redo = useCallback((press: number) => change(press, { undone: false }), [change]);

  /** After a reset: nothing recorded so far counts, also what this page still holds. */
  const clear = () => {
    forget();
    setLocal((l) => ({
      key,
      errors: [],
      hesitations: [],
      removed: [
        ...l.removed,
        ...(task?.error_logs ?? []).map((e) => e.id),
        ...(task?.hesitation_logs ?? []).map((h) => h.id),
        ...[...l.errors, ...l.hesitations].flatMap((p) => p.id ?? []),
      ],
      actions: 0,
    }));
  };

  return {
    errorCounts,
    errorTotal: errors.logs.length + errors.presses.length,
    hesitationCount: hesitations.logs.length + hesitations.presses.length,
    actionCount,
    addAction: (by: 1 | -1) => setActions(Math.max(0, actionCount + by)),
    addError,
    addHesitation,
    logged,
    undo,
    redo,
    clear,
    /** The result holds the number now. */
    saved: forget,
  };
}
