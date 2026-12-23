// The closing questionnaires of a session, in the order they are asked. The
// participant's link and the evaluator's cockpit read the same queue.

import { customKey, earlierVersions, toInstrumentDef } from "@/lib/custom-instruments";
import {
  INSTRUMENTS,
  type InstrumentAnswerRow,
  type InstrumentDef,
  type InstrumentKey,
} from "@/lib/instruments";
import type { CustomInstrument } from "@/types/database";

/**
 * Takes every version, archived included. NASA-TLX and UEQ-S in the template's
 * array order (SUS excluded), then the active own questionnaires in sort_order,
 * each with the keys of its earlier versions.
 */
export function administeredDefs(
  instruments: readonly string[] | null | undefined,
  custom: readonly CustomInstrument[] | null | undefined,
): InstrumentDef[] {
  // Keys with no definition here, SUS among them, are passed over.
  const standard = (instruments ?? [])
    .filter((key): key is InstrumentKey => Object.prototype.hasOwnProperty.call(INSTRUMENTS, key))
    .map((key) => INSTRUMENTS[key]);
  const all = custom ?? [];
  const own = all
    .filter((c) => !c.archived_at)
    .sort((a, b) => a.sort_order - b.sort_order)
    .map((c) => ({
      ...toInstrumentDef(c),
      earlierKeys: earlierVersions(c.id, all).map((v) => customKey(v.id)),
    }));
  return [...standard, ...own];
}

/** Complete on its own key, or any row under one of its earlierKeys: a version's answers are written in one insert. */
export function defAnswered(def: InstrumentDef, rows: readonly InstrumentAnswerRow[]): boolean {
  if (rows.some((r) => def.earlierKeys?.includes(r.instrument))) return true;
  const answered = new Set(
    rows.filter((r) => r.instrument === def.key).map((r) => r.item_number),
  );
  return def.items.every((i) => answered.has(i.number));
}

/** The first one neither answered nor in `submitted`, by its own key or an earlier version's. */
export function nextDef(
  defs: readonly InstrumentDef[],
  rows: readonly InstrumentAnswerRow[],
  submitted: ReadonlySet<string>,
): InstrumentDef | undefined {
  return defs.find(
    (def) =>
      ![def.key, ...(def.earlierKeys ?? [])].some((key) => submitted.has(key)) &&
      !defAnswered(def, rows),
  );
}

export type SubmitFailure = "already-answered" | "changed" | "gone" | "failed";

/**
 * Why the database did not take a questionnaire's answers. The two messages are
 * those of migration 072's trigger, whose refusals all share one code.
 */
export function submitFailure(error: unknown): SubmitFailure {
  const { code, message } = (error ?? {}) as { code?: unknown; message?: unknown };
  if (code === "23505") return "already-answered";
  if (message === "questionnaire changed") return "changed";
  if (message === "questionnaire removed" || code === "23503") return "gone";
  return "failed";
}
