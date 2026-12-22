import { hasMeasuredTime } from "@/lib/metrics";
import { calculateSusScore } from "@/lib/sus";

type Logged = { timestamp_seconds: number | null };

/** What the tape reads of one task of a session. */
export interface TapeTask {
  sort_order: number;
  time_seconds: number | null;
  completion_status: string | null;
  error_logs: Logged[];
  hesitation_logs: Logged[];
  template_tasks?: { name: string } | null;
}

export interface TapeMark {
  /** Where it fell, in percent of the whole session. */
  at: number;
  kind: "error" | "hesitation";
}

export interface SessionTape {
  marks: TapeMark[];
  errors: number;
  hesitations: number;
  /** Logged, but with no time to say where they belong on the tape. */
  unplaced: number;
  tasks: number;
  /** How many tasks have an outcome, skipped ones included. */
  closed: number;
  /** The first task without an outcome. */
  next: { number: number; name: string } | null;
  sus: number | null;
}

/**
 * The errors and hesitations of a session laid end to end, task after task.
 *
 * Each mark was logged with the seconds since its own task began, so a task is
 * as long as its measured time, or as its last mark when that came later or
 * nothing was measured. A mark without seconds is counted and never drawn:
 * putting it at the start would invent a difficult first moment.
 */
export function buildTape(
  taskResults: TapeTask[],
  susAnswers: { question_number: number; score: number }[] = [],
): SessionTape {
  const tasks = [...taskResults].sort((a, b) => a.sort_order - b.sort_order);
  const placed: { second: number; kind: TapeMark["kind"] }[] = [];
  let start = 0;
  let errors = 0;
  let hesitations = 0;

  for (const task of tasks) {
    const logs = [
      ...task.error_logs.map((l) => ({ s: l.timestamp_seconds, kind: "error" as const })),
      ...task.hesitation_logs.map((l) => ({ s: l.timestamp_seconds, kind: "hesitation" as const })),
    ];
    errors += task.error_logs.length;
    hesitations += task.hesitation_logs.length;

    const timed = hasMeasuredTime(task);
    const last = Math.max(0, ...logs.map((l) => l.s ?? 0));
    // Every log of a task whose clock never ran says second zero.
    if (!timed && last === 0) continue;
    for (const { s, kind } of logs) {
      if (s !== null) placed.push({ second: start + s, kind });
    }
    start += Math.max(timed ? task.time_seconds! : 0, last);
  }

  const next = tasks.findIndex((t) => t.completion_status === null);
  return {
    marks: placed
      .map(({ second, kind }) => ({ at: (second / start) * 100, kind }))
      .sort((a, b) => a.at - b.at),
    errors,
    hesitations,
    unplaced: errors + hesitations - placed.length,
    tasks: tasks.length,
    closed: tasks.filter((t) => t.completion_status !== null).length,
    next: next < 0 ? null : { number: next + 1, name: tasks[next].template_tasks?.name ?? "" },
    sus: calculateSusScore(susAnswers),
  };
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The tape in words, for screen readers and for the title on hover. */
export function describeTape(tape: SessionTape): string {
  if (tape.errors + tape.hesitations === 0) return "No errors or hesitations logged";
  const said = `${count(tape.errors, "error", "errors")}, ${count(tape.hesitations, "hesitation", "hesitations")}`;
  return tape.unplaced > 0 ? `${said} logged (${tape.unplaced} without a time)` : `${said} logged`;
}
