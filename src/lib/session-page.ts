/**
 * The rules behind the session page's order: the figures of the session at a
 * glance, which questionnaire tabs exist, a task's events in time order, and
 * the one-line summaries of "How the session was run". Pure functions, so the
 * page decides nothing it cannot be tested on.
 */

import type { RaterAgreement, TaskScore } from "@/lib/agreement";
import { INSTRUMENT_KEYS, administersSus } from "@/lib/instruments";
import type { ModerationResult, ModerationSummary } from "@/lib/moderation";
import { calculateSusScore, getSusLabel } from "@/lib/sus";
import type { ErrorLog, ObserverNote, TaskResultWithRelations } from "@/types";

/** The rows of "How the session was run", in the order they are shown. */
const LEDGER_KEYS = ["corrections", "notes", "agreement", "auto-events"] as const;
export type LedgerKey = (typeof LEDGER_KEYS)[number];

/** `?show=` opens one row of "How the session was run"; anything else is dropped. */
export function parseSessionSearch(search: Record<string, unknown>): { show?: LedgerKey } {
  const show = search.show;
  return typeof show === "string" && (LEDGER_KEYS as readonly string[]).includes(show)
    ? { show: show as LedgerKey }
    : {};
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const times = (n: number) => (n === 1 ? "once" : `${n} times`);

/** How the session went, in one look. Practice tasks are left out, as in the charts. */
export interface Glance {
  tasks: number;
  succeeded: number;
  partly: number;
  errors: number;
  hesitations: number;
  sus: number | null;
  susLabel: string | null;
}

/**
 * The glance's figures. Errors and hesitations are the table's counts, which
 * Edit Data may have changed, not the logged events the tape draws.
 */
export function sessionGlance(
  results: Pick<
    TaskResultWithRelations,
    "completion_status" | "error_count" | "hesitation_count" | "template_tasks"
  >[],
  susAnswers: { question_number: number; score: number }[],
): Glance | null {
  const measured = results.filter((r) => !r.template_tasks.is_practice);
  if (measured.length === 0) return null;
  const sus = calculateSusScore(susAnswers);
  return {
    tasks: measured.length,
    succeeded: measured.filter((r) => r.completion_status === "success").length,
    partly: measured.filter((r) => r.completion_status === "partial").length,
    errors: measured.reduce((sum, r) => sum + r.error_count, 0),
    hesitations: measured.reduce((sum, r) => sum + r.hesitation_count, 0),
    sus,
    susLabel: sus === null ? null : getSusLabel(sus),
  };
}

/**
 * SUS is opt-in per template (migration 049). Answers already collected keep it
 * shown even if the template later opts out, so no recorded data becomes
 * unreachable.
 */
export function susShown(input: {
  instruments: string[] | null | undefined;
  susAnswers: number;
}): boolean {
  return administersSus(input.instruments) || input.susAnswers > 0;
}

/**
 * The Questionnaires tab: shown when any questionnaire is given or answered. An
 * own questionnaire is given while it is active; an archived one shows only
 * through its answers.
 */
export function questionnairesShown(input: {
  instruments: string[] | null | undefined;
  customInstruments?: readonly { archived_at: string | null }[] | null;
  susAnswers: number;
  instrumentAnswers: number;
}): boolean {
  const others: readonly string[] = INSTRUMENT_KEYS;
  return (
    susShown(input) ||
    (input.instruments ?? []).some((k) => others.includes(k)) ||
    (input.customInstruments ?? []).some((c) => !c.archived_at) ||
    input.instrumentAnswers > 0
  );
}

/** One logged error or hesitation of a task. `t` is seconds into the task. */
export interface TaskEvent {
  id: string;
  kind: "error" | "hesitation";
  t: number | null;
  text: string;
}

/** What went wrong: the kind the evaluator pressed, and the note if there is one. */
export function errorText(e: ErrorLog): string {
  const type = e.template_error_types;
  return [type && `${type.code}: ${type.label}`, e.description].filter(Boolean).join(". ") || "No type recorded";
}

/** A task's errors and hesitations in the order they happened; untimed ones last. */
export function taskEvents(
  tr: Pick<TaskResultWithRelations, "error_logs" | "hesitation_logs">,
): TaskEvent[] {
  const time = (t: number | null) => (t != null ? Number(t) : null);
  const events: TaskEvent[] = [
    ...tr.error_logs.map((e) => ({
      id: e.id,
      kind: "error" as const,
      t: time(e.timestamp_seconds),
      text: errorText(e),
    })),
    ...tr.hesitation_logs.map((h) => ({
      id: h.id,
      kind: "hesitation" as const,
      t: time(h.timestamp_seconds),
      text: h.note || "No note",
    })),
  ];
  return events.sort((a, b) => {
    if (a.t === null) return b.t === null ? 0 : 1;
    if (b.t === null) return -1;
    return a.t - b.t;
  });
}

/** Task results as `summarizeModeration` reads them. */
export function moderationResults(taskResults: TaskResultWithRelations[]): ModerationResult[] {
  return taskResults.map((tr) => ({
    task_id: tr.task_id,
    task_name: tr.template_tasks.name,
    is_practice: tr.template_tasks.is_practice,
    completion_status: tr.completion_status,
    action_count: tr.action_count,
    error_count: tr.error_count,
    hesitation_count: tr.hesitation_count,
  }));
}

/** The primary evaluator's scores of the measured tasks, as `sessionAgreement` reads them. */
export function primaryScores(taskResults: TaskResultWithRelations[]): TaskScore[] {
  return taskResults
    .filter((tr) => !tr.template_tasks.is_practice)
    .map((tr) => ({
      task_id: tr.task_id,
      completion_status: tr.completion_status,
      action_count: tr.action_count,
      error_count: tr.error_count,
      hesitation_count: tr.hesitation_count,
      seq_rating: tr.seq_rating,
    }));
}

/**
 * The Corrections line. `warn` marks what changes how the numbers read: a
 * reset (the task was attempted twice) or a success with nothing counted (more
 * likely unlogged than effortless). A session nobody recorded is never called
 * clean: "Not recorded for this session" stands for the parts that need
 * logging (undos, step backs, timer resets), and what the session still knows
 * (resets, skipped tasks, successes with nothing counted) follows it.
 */
export function describeCorrections(s: ModerationSummary): { text: string; warn: boolean } {
  const warn = s.resets.length > 0 || s.silentSuccesses.length > 0;
  const logged = s.recorded;

  const parts: string[] = [];
  if (s.resets.length > 0) parts.push(plural(s.resets.length, "task reset"));
  if (logged && s.undos.error > 0) parts.push(`${plural(s.undos.error, "logged error")} undone`);
  if (logged && s.undos.hesitation > 0) parts.push(`${plural(s.undos.hesitation, "logged hesitation")} undone`);
  if (logged && s.undos.action > 0) parts.push(`${plural(s.undos.action, "action count")} undone`);
  if (logged && s.stepBacks > 0) parts.push(`went back a task ${times(s.stepBacks)}`);
  if (logged && s.timerResets > 0) parts.push(`timer reset ${times(s.timerResets)}`);
  if (s.skipped.length > 0) parts.push(`${plural(s.skipped.length, "task")} skipped`);
  if (s.silentSuccesses.length > 0) {
    parts.push(`${plural(s.silentSuccesses.length, "success", "successes")} with nothing counted`);
  }

  if (!logged) return { text: ["Not recorded for this session", ...parts].join(", "), warn };
  if (parts.length === 0) return { text: "None: nothing undone, reset or revisited", warn: false };
  const text = parts.join(", ");
  return { text: text.charAt(0).toUpperCase() + text.slice(1), warn };
}

/** Someone's email, or the start of their id when there is none, as the details show it. */
const who = (email: string | null, id: string) => email ?? `${id.slice(0, 8)}…`;

/** The Observer notes line: how many, and by whom. */
export function describeNotes(notes: Pick<ObserverNote, "author_id" | "author_email">[]): string {
  if (notes.length === 0) return "No notes";
  const authors = new Map<string, string | null>();
  for (const n of notes) authors.set(n.author_id, authors.get(n.author_id) ?? n.author_email);
  const count = plural(notes.length, "note");
  if (authors.size > 1) return `${count} by ${authors.size} people`;
  const [[id, email]] = authors;
  return `${count} by ${who(email, id)}`;
}

/** The Agreement line: the first co-rater's kappa and its band, and how many more. */
export function describeAgreement(a: RaterAgreement[]): string {
  if (a.length === 0) return "No co-ratings";
  const [first] = a;
  const { kappa, label } = first.completion;
  const line = `${who(first.raterEmail, first.raterId)}: ${
    kappa === null ? label : `kappa ${kappa.toFixed(2)}, ${label}`
  }`;
  return a.length > 1 ? `${line} and ${a.length - 1} more` : line;
}

/** One row of "How the session was run". */
export interface LedgerRow {
  key: LedgerKey;
  label: string;
  summary: string;
  warn: boolean;
  open: boolean;
}

/**
 * The rows of "How the session was run", in a fixed order: corrections,
 * observer notes, agreement, auto-captured events. A row exists only when it
 * has something to say; Corrections only on a completed session. A row starts
 * open when the address names it, and Corrections also when it warns.
 */
export function ledgerRows(input: {
  completed: boolean;
  corrections: ModerationSummary | null;
  notes: Pick<ObserverNote, "author_id" | "author_email">[];
  agreements: RaterAgreement[];
  autoEvents: { total: number; manual: number } | null;
  show?: LedgerKey;
}): LedgerRow[] {
  const rows: LedgerRow[] = [];
  const row = (key: LedgerKey, label: string, summary: string, warn = false) =>
    rows.push({ key, label, summary, warn, open: warn || input.show === key });

  if (input.completed && input.corrections) {
    const c = describeCorrections(input.corrections);
    row("corrections", "Corrections", c.text, c.warn);
  }
  if (input.notes.length > 0) row("notes", "Observer notes", describeNotes(input.notes));
  if (input.agreements.length > 0) row("agreement", "Agreement", describeAgreement(input.agreements));
  if (input.autoEvents && input.autoEvents.total > 0) {
    const { total, manual } = input.autoEvents;
    row(
      "auto-events",
      "Auto-captured events",
      `${plural(total, "event")} captured, ${plural(manual, "action")} counted by hand`,
    );
  }
  return rows;
}
