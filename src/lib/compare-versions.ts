// Comparing two versions of a design, each tested as its own template.
// Everything here is pure: the page only renders what these functions return.

import { definitionChanged } from "@/lib/custom-instruments";
import type { Cell, ExportTable } from "@/lib/export-data";
import {
  administersSus,
  NASA_TLX,
  scoreTlx,
  scoreUeqS,
  UEQ_S,
  type InstrumentAnswerRow,
} from "@/lib/instruments";
import { hasMeasuredTime } from "@/lib/metrics";
import {
  confidenceInterval95,
  geometricMean,
  logRatio95,
  mean,
  proportionDifference95,
  susConfidenceInterval95,
  welchDifference95,
  type ConfidenceInterval,
} from "@/lib/stats";
import { calculateSusScore } from "@/lib/sus";
import type { CustomInstrument } from "@/types/database";

export type Side = "before" | "after";

/** The fields of a `template_tasks` row that matching needs. */
export interface ComparableTask {
  id: string;
  name: string;
  sort_order: number;
  is_practice: boolean;
}

export interface TaskPair {
  before: ComparableTask;
  after: ComparableTask;
  by: "name" | "hand";
}

export interface TaskMatch {
  /** In Before's sort_order, pairs by hand and by name together. */
  pairs: TaskPair[];
  /** In Before's sort_order. */
  onlyBefore: ComparableTask[];
  /** In After's sort_order. */
  onlyAfter: ComparableTask[];
}

/**
 * The form of a task name that matching compares: accents dropped, lower
 * case, runs of white space made one space, no space at the ends. So
 * "  Buy a  Single ticket " and "buy a single ticket" are the same task,
 * and so are "Café menu" and "Cafe menu".
 */
export function taskNameKey(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** Measured tasks only, in sort_order, without touching the caller's array. */
function measured(tasks: readonly ComparableTask[]): ComparableTask[] {
  return tasks
    .filter((t) => !t.is_practice)
    .sort((a, b) => a.sort_order - b.sort_order);
}

/**
 * Pair the tasks of two versions. Never by position: one task inserted in
 * After would shift every pair after it and the page would look right while
 * being wrong.
 *
 * 1. Pairs by hand come first, in the order given. A pair is ignored when
 *    its Before id is not a measured task of Before, its After id is not a
 *    measured task of After, or either task is already in an earlier pair.
 *    Such pairs go stale when a template changes after a link was shared.
 * 2. The tasks left are paired by `taskNameKey`. Where several tasks share a
 *    name, the first in sort_order on each side pair, then the second, and
 *    so on; the extra ones stay unpaired.
 *
 * Practice tasks are in no list, as on the Analytics page.
 */
export function matchTasks(
  before: readonly ComparableTask[],
  after: readonly ComparableTask[],
  byHand: readonly (readonly [beforeId: string, afterId: string])[] = [],
): TaskMatch {
  const beforeTasks = measured(before);
  const afterTasks = measured(after);
  const beforeById = new Map(beforeTasks.map((t) => [t.id, t]));
  const afterById = new Map(afterTasks.map((t) => [t.id, t]));
  // Kept per side: the same template may be on both sides.
  const usedBefore = new Set<string>();
  const usedAfter = new Set<string>();
  const pairs: TaskPair[] = [];

  for (const [beforeId, afterId] of byHand) {
    const b = beforeById.get(beforeId);
    const a = afterById.get(afterId);
    if (!b || !a || usedBefore.has(b.id) || usedAfter.has(a.id)) continue;
    pairs.push({ before: b, after: a, by: "hand" });
    usedBefore.add(b.id);
    usedAfter.add(a.id);
  }

  // After's remaining tasks by name, each list in sort_order.
  const afterByKey = new Map<string, ComparableTask[]>();
  for (const a of afterTasks) {
    if (usedAfter.has(a.id)) continue;
    const key = taskNameKey(a.name);
    const list = afterByKey.get(key);
    if (list) list.push(a);
    else afterByKey.set(key, [a]);
  }

  for (const b of beforeTasks) {
    if (usedBefore.has(b.id)) continue;
    const a = afterByKey.get(taskNameKey(b.name))?.shift();
    if (!a) continue;
    pairs.push({ before: b, after: a, by: "name" });
    usedBefore.add(b.id);
    usedAfter.add(a.id);
  }

  const beforeRank = new Map(beforeTasks.map((t, i) => [t.id, i]));
  pairs.sort(
    (p, q) => beforeRank.get(p.before.id)! - beforeRank.get(q.before.id)!,
  );

  return {
    pairs,
    onlyBefore: beforeTasks.filter((t) => !usedBefore.has(t.id)),
    onlyAfter: afterTasks.filter((t) => !usedAfter.has(t.id)),
  };
}

// ---------------------------------------------------------------------------
// One row per task and measure.

/** Fewer values than this on a side and there is no interval: Too few to tell. */
export const MIN_PER_SIDE = 2;
/** A side with fewer sessions than this gets a notice. */
export const FEW_PER_SIDE = 5;

/** The fields of a `task_results` row that comparing needs. */
export interface ComparableResult {
  task_id: string;
  completion_status: "success" | "partial" | "failure" | "skipped" | null;
  time_seconds: number | string | null;
  action_count: number | null;
  error_count: number;
  seq_rating: number | null;
}

/** A completed session that is not a pilot, with what comparing reads. */
export interface ComparableSession {
  id: string;
  participant_id: string;
  task_results: ComparableResult[];
  sus_answers: { question_number: number; score: number }[];
  instrument_answers: InstrumentAnswerRow[];
}

export type TaskMeasure = "completion" | "time" | "errors" | "actions" | "seq";
export type QuestionnaireMeasure =
  | "sus"
  | "tlx"
  | "ueq_pragmatic"
  | "ueq_hedonic"
  | "ueq_overall";

/**
 * - too_few: fewer than MIN_PER_SIDE values on a side, or an interval of zero
 *   width between sides that differ, which is too little to rest a reading on.
 * - unclear: the interval includes no change (an end at exactly 0 counts), or
 *   neither side varies and both are the same.
 * - better, worse: the interval lies on one side of no change, read by the
 *   direction of the measure.
 */
export type Reading = "too_few" | "unclear" | "better" | "worse";

export interface ComparisonRow {
  measure: TaskMeasure | QuestionnaireMeasure;
  /** Task rows only. */
  pair?: TaskPair;
  nBefore: number;
  nAfter: number;
  /** Completion in %, time as the geometric mean in s, otherwise a mean. */
  before: number | null;
  after: number | null;
  /** After − before: points for completion, percent for time. */
  change: number | null;
  low: number | null;
  high: number | null;
  reading: Reading;
  /** Questionnaire rows only: each side's own 95% interval, for the tiles. */
  sides?: Record<"before" | "after", ConfidenceInterval | null>;
}

const WELCH = "Welch t interval";
const UEQ_RANGE = "−3 to +3";

export const MEASURES: Record<
  ComparisonRow["measure"],
  {
    label: string;
    betterWhen: "higher" | "lower";
    method: string;
    unit: string;
  }
> = {
  completion: {
    label: "Completion",
    betterWhen: "higher",
    method: "Adjusted Wald interval",
    unit: "%",
  },
  time: {
    label: "Typical time",
    betterWhen: "lower",
    method: "Welch t interval on log times",
    unit: "s",
  },
  errors: {
    label: "Errors",
    betterWhen: "lower",
    method: WELCH,
    unit: "per participant",
  },
  actions: {
    label: "Actions",
    betterWhen: "lower",
    method: WELCH,
    unit: "per participant",
  },
  seq: {
    label: "Ease (SEQ)",
    betterWhen: "higher",
    method: WELCH,
    unit: "1 to 7",
  },
  sus: { label: "SUS", betterWhen: "higher", method: WELCH, unit: "0 to 100" },
  tlx: {
    label: "NASA-TLX",
    betterWhen: "lower",
    method: WELCH,
    unit: "0 to 100",
  },
  ueq_pragmatic: {
    label: "UEQ-S pragmatic quality",
    betterWhen: "higher",
    method: WELCH,
    unit: UEQ_RANGE,
  },
  ueq_hedonic: {
    label: "UEQ-S hedonic quality",
    betterWhen: "higher",
    method: WELCH,
    unit: UEQ_RANGE,
  },
  ueq_overall: {
    label: "UEQ-S overall",
    betterWhen: "higher",
    method: WELCH,
    unit: UEQ_RANGE,
  },
};

/**
 * What the dots of the chart and the Before and After columns of the task
 * table hold, as the page and a downloaded chart name it. Time is a typical
 * time, not the average of the Analytics page, and says so.
 */
export const TASK_HEADING: Record<TaskMeasure, string> = {
  completion: "Completion",
  time: "Typical time (geometric mean)",
  errors: "Errors per participant",
  actions: "Actions per participant",
  seq: "Ease (SEQ, 1 to 7)",
};

/**
 * Read an interval of after − before. One that includes no change, an end
 * at exactly 0 included, cannot tell the versions apart. Otherwise the side
 * of 0 it lies on and the direction of the measure decide. An end that is
 * not a finite number tells nothing: Too few to tell, never better or worse.
 */
export function readInterval(
  low: number,
  high: number,
  betterWhen: "higher" | "lower",
): Reading {
  if (!Number.isFinite(low) || !Number.isFinite(high)) return "too_few";
  if (low <= 0 && high >= 0) return "unclear";
  const rose = low > 0;
  return rose === (betterWhen === "higher") ? "better" : "worse";
}

/** A change and its interval in the units of the row, not yet read. */
interface Change {
  change: number;
  low: number;
  high: number;
  /** The sides are exactly equal: a difference of 0, or a ratio of 1. */
  same: boolean;
}

/** What a row says about each side, before the change is read. */
type RowSides = Pick<ComparisonRow, "nBefore" | "nAfter" | "before" | "after">;

/**
 * Put a row together, for a task or a questionnaire. No change at all (a
 * side below MIN_PER_SIDE) is Too few to tell. An interval of zero width,
 * which only happens when neither side varies, is not shown: equal sides
 * read No clear difference and different ones Too few to tell, so the
 * strongest reading never rests on the weakest data. A change or an end
 * that is not a finite number, which no real input gives, is Too few to
 * tell too.
 */
function buildRow(
  common: Omit<ComparisonRow, "change" | "low" | "high" | "reading">,
  c: Change | null,
): ComparisonRow {
  // A change or an end that is not a finite number has nothing to show.
  if (
    !c ||
    !Number.isFinite(c.change) ||
    !Number.isFinite(c.low) ||
    !Number.isFinite(c.high)
  ) {
    return {
      ...common,
      change: null,
      low: null,
      high: null,
      reading: "too_few",
    };
  }
  if (c.low === c.high) {
    return {
      ...common,
      change: c.change,
      low: null,
      high: null,
      reading: c.same ? "unclear" : "too_few",
    };
  }
  return {
    ...common,
    change: c.change,
    low: c.low,
    high: c.high,
    reading: readInterval(c.low, c.high, MEASURES[common.measure].betterWhen),
  };
}

function resultsOf(
  sessions: readonly ComparableSession[],
  taskId: string,
): ComparableResult[] {
  return sessions.flatMap((s) =>
    s.task_results.filter((r) => r.task_id === taskId),
  );
}

/**
 * The values of a measure, one for each result that counts for it:
 * - time: only what `hasMeasuredTime` accepts, so no zero and no skipped
 *   task, as on the Analytics page;
 * - errors: results of a task that ran, so not skipped and not without a
 *   status (a task never run has an error count of 0 that means nothing).
 *   The Analytics page differs here: its error total counts every result;
 * - actions and ease: every result that holds one, as the action averages
 *   of the Analytics page do.
 */
function valuesOf(
  results: ComparableResult[],
  measure: Exclude<TaskMeasure, "completion">,
): number[] {
  switch (measure) {
    case "time":
      return results.filter(hasMeasuredTime).map((r) => Number(r.time_seconds));
    case "errors":
      return results
        .filter(
          (r) =>
            r.completion_status != null && r.completion_status !== "skipped",
        )
        .map((r) => r.error_count);
    case "actions":
      return results.flatMap((r) =>
        r.action_count != null ? [r.action_count] : [],
      );
    case "seq":
      return results.flatMap((r) =>
        r.seq_rating != null ? [r.seq_rating] : [],
      );
  }
}

const enough = (nBefore: number, nAfter: number) =>
  nBefore >= MIN_PER_SIDE && nAfter >= MIN_PER_SIDE;

/**
 * Each side's mean and a Welch interval of their difference, not yet read.
 * A side with values but too few for an interval keeps its plain mean.
 */
function meansCompared(
  b: number[],
  a: number[],
): { sides: RowSides; change: Change | null } {
  const average = (v: number[]) => (v.length > 0 ? mean(v) : null);
  const d = enough(b.length, a.length) ? welchDifference95(b, a) : null;
  return {
    sides: {
      nBefore: b.length,
      nAfter: a.length,
      before: d ? d.a : average(b),
      after: d ? d.b : average(a),
    },
    change: d && {
      change: d.change,
      low: d.low,
      high: d.high,
      same: d.change === 0,
    },
  };
}

/**
 * Compare one pair of tasks on one measure. Before's sessions are read by
 * the Before task's id and After's by the After task's id.
 *
 * - Completion: successes over results with any status, skipped included and
 *   partial not a success, as on the Analytics page; percentages, a change
 *   in points and an adjusted Wald interval.
 * - Time: the geometric mean ("typical time") of each side, a change in
 *   percent and a Welch interval on the log times.
 * - Errors, actions and ease: means, a difference and a Welch interval.
 */
export function compareTask(
  pair: TaskPair,
  before: readonly ComparableSession[],
  after: readonly ComparableSession[],
  measure: TaskMeasure,
): ComparisonRow {
  const resultsBefore = resultsOf(before, pair.before.id);
  const resultsAfter = resultsOf(after, pair.after.id);

  if (measure === "completion") {
    const count = (results: ComparableResult[]) => {
      const run = results.filter((r) => r.completion_status != null);
      return {
        n: run.length,
        x: run.filter((r) => r.completion_status === "success").length,
      };
    };
    const b = count(resultsBefore);
    const a = count(resultsAfter);
    const percent = (c: { n: number; x: number }) =>
      c.n > 0 ? (c.x / c.n) * 100 : null;
    const d = enough(b.n, a.n)
      ? proportionDifference95(b.x, b.n, a.x, a.n)
      : null;
    return buildRow(
      {
        measure,
        pair,
        nBefore: b.n,
        nAfter: a.n,
        before: percent(b),
        after: percent(a),
      },
      d && {
        change: d.change * 100,
        low: d.low * 100,
        high: d.high * 100,
        same: d.change === 0,
      },
    );
  }

  const b = valuesOf(resultsBefore, measure);
  const a = valuesOf(resultsAfter, measure);
  const counts = { nBefore: b.length, nAfter: a.length };

  if (measure === "time") {
    const typical = (v: number[]) => (v.length > 0 ? geometricMean(v) : null);
    const r = enough(b.length, a.length) ? logRatio95(b, a) : null;
    const percent = (ratio: number) => (ratio - 1) * 100;
    return buildRow(
      {
        measure,
        pair,
        ...counts,
        before: r ? r.a : typical(b),
        after: r ? r.b : typical(a),
      },
      r && {
        change: percent(r.ratio),
        low: percent(r.low),
        high: percent(r.high),
        same: r.ratio === 1,
      },
    );
  }

  const means = meansCompared(b, a);
  return buildRow({ measure, pair, ...means.sides }, means.change);
}

// ---------------------------------------------------------------------------
// Questionnaires, notices, text and the CSV table.

/** The fields of a `templates` row that comparing needs. */
export interface ComparableTemplate {
  id: string;
  name: string;
  instruments: string[];
  template_tasks: ComparableTask[];
  /** The questionnaires the evaluator wrote that are in force. */
  custom_instruments?: CustomInstrument[];
}

/** One version: its template, completed sessions that are not pilots, and how many pilots were left out. */
export interface ComparisonSide {
  template: ComparableTemplate;
  sessions: ComparableSession[];
  pilotCount: number;
}

/** A questionnaire asked in one version only, so not compared. */
export interface OneSided {
  name: "SUS" | "NASA-TLX" | "UEQ-S";
  side: Side;
}

const SIDES: readonly Side[] = ["before", "after"];
const SIDE_NAMES: Record<Side, string> = { before: "Before", after: "After" };

interface QuestionnaireScale {
  measure: QuestionnaireMeasure;
  /** A session's score, or null when its answers are not all there. */
  score: (s: ComparableSession) => number | null;
  /** A side's own interval, for the tiles. */
  interval: (scores: number[]) => ConfidenceInterval | null;
}

/** In the order of the page: SUS, NASA-TLX, then the UEQ-S scales. */
const QUESTIONNAIRES: {
  name: OneSided["name"];
  asks: (instruments: string[]) => boolean;
  scales: QuestionnaireScale[];
}[] = [
  {
    name: "SUS",
    asks: administersSus,
    scales: [
      {
        measure: "sus",
        score: (s) => calculateSusScore(s.sus_answers),
        interval: susConfidenceInterval95,
      },
    ],
  },
  {
    name: "NASA-TLX",
    asks: (instruments) => instruments.includes(NASA_TLX.key),
    scales: [
      {
        measure: "tlx",
        score: (s) => scoreTlx(s.instrument_answers)?.overall ?? null,
        interval: confidenceInterval95,
      },
    ],
  },
  {
    name: "UEQ-S",
    asks: (instruments) => instruments.includes(UEQ_S.key),
    scales: [
      {
        measure: "ueq_pragmatic",
        score: (s) => scoreUeqS(s.instrument_answers)?.pragmatic ?? null,
        interval: confidenceInterval95,
      },
      {
        measure: "ueq_hedonic",
        score: (s) => scoreUeqS(s.instrument_answers)?.hedonic ?? null,
        interval: confidenceInterval95,
      },
      {
        measure: "ueq_overall",
        score: (s) => scoreUeqS(s.instrument_answers)?.overall ?? null,
        interval: confidenceInterval95,
      },
    ],
  },
];

function questionnaireRow(
  scale: QuestionnaireScale,
  before: readonly ComparableSession[],
  after: readonly ComparableSession[],
): ComparisonRow {
  const scores = (sessions: readonly ComparableSession[]) =>
    sessions.flatMap((s) => {
      const score = scale.score(s);
      return score == null ? [] : [score];
    });
  const b = scores(before);
  const a = scores(after);
  const means = meansCompared(b, a);
  return buildRow(
    {
      measure: scale.measure,
      ...means.sides,
      sides: { before: scale.interval(b), after: scale.interval(a) },
    },
    means.change,
  );
}

/**
 * Compare the questionnaires both versions asked: SUS (from `instruments`,
 * as `administersSus` reads it), the NASA-TLX overall score and the three
 * UEQ-S scales, each scored as everywhere else in the app. A session whose
 * answers are not all there gives no score. A questionnaire both versions
 * asked keeps its rows even with no answers on a side (they read Too few to
 * tell); one asked in a single version has no row and is named instead.
 */
export function compareQuestionnaires(
  before: ComparisonSide,
  after: ComparisonSide,
): { rows: ComparisonRow[]; onlyOneSide: OneSided[] } {
  const rows: ComparisonRow[] = [];
  const onlyOneSide: OneSided[] = [];
  for (const q of QUESTIONNAIRES) {
    const inBefore = q.asks(before.template.instruments);
    const inAfter = q.asks(after.template.instruments);
    if (inBefore && inAfter) {
      for (const scale of q.scales) {
        rows.push(questionnaireRow(scale, before.sessions, after.sessions));
      }
    } else if (inBefore || inAfter) {
      onlyOneSide.push({ name: q.name, side: inBefore ? "before" : "after" });
    }
  }
  return { rows, onlyOneSide };
}

/** A questionnaire the evaluator wrote, and how the two templates have it now. Never compared. */
export interface OwnQuestionnaire {
  name: string;
  asked: "same" | "different" | Side;
}

/**
 * The questionnaires the two templates have now, paired by `taskNameKey` as
 * tasks are: each template has its own rows, so only the name links them. A
 * name with an empty key pairs only with the very same trimmed name. A pair is
 * the same when its wording and scoring are; name and source change neither.
 * Among several of one name, unchanged ones pair first, then the others in
 * order. In Before's order, then those only After has.
 */
export function ownQuestionnaires(
  before: ComparisonSide,
  after: ComparisonSide,
): OwnQuestionnaire[] {
  const inOrder = (side: ComparisonSide) =>
    [...(side.template.custom_instruments ?? [])].sort(
      (a, b) => a.sort_order - b.sort_order || a.id.localeCompare(b.id),
    );
  const key = (q: CustomInstrument) => taskNameKey(q.name) || q.name.trim();
  const unchanged = (a: CustomInstrument, b: CustomInstrument) =>
    !definitionChanged(a, { ...b, name: a.name, source: a.source });

  const first = inOrder(before);
  const unpaired = inOrder(after);
  const asked = new Map<CustomInstrument, "same" | "different">();
  const pair = (verdict: "same" | "different", fits: typeof unchanged) => {
    for (const a of first) {
      if (asked.has(a)) continue;
      const at = unpaired.findIndex((b) => key(a) === key(b) && fits(a, b));
      if (at < 0) continue;
      unpaired.splice(at, 1);
      asked.set(a, verdict);
    }
  };
  pair("same", unchanged);
  pair("different", () => true);

  return [
    ...first.map((a): OwnQuestionnaire => ({ name: a.name, asked: asked.get(a) ?? "before" })),
    ...unpaired.map((b): OwnQuestionnaire => ({ name: b.name, asked: "after" })),
  ];
}

function ownLine({ name, asked }: OwnQuestionnaire): string {
  if (asked === "same") {
    return `"${name}" is in both templates as they are now, but only SUS, NASA-TLX and UEQ-S are compared here. Analytics shows its scores.`;
  }
  if (asked === "different") {
    return `"${name}" is not the same in the two templates as they are now, so its scores cannot be compared.`;
  }
  return `"${name}" is only in the ${SIDE_NAMES[asked]} template as it is now, so it is not compared.`;
}

export interface ComparisonNotes {
  /** Completed sessions that are not pilots. */
  sessions: Record<Side, number>;
  pilots: Record<Side, number>;
  /** Distinct `participant_id`s with a session on both sides. */
  sharedParticipants: number;
  /** Sides with fewer than FEW_PER_SIDE sessions, a side with none included. */
  few: Side[];
}

export function comparisonNotes(
  before: ComparisonSide,
  after: ComparisonSide,
): ComparisonNotes {
  const people = (s: ComparisonSide) =>
    new Set(s.sessions.map((x) => x.participant_id));
  const inBefore = people(before);
  const sides = { before, after };
  return {
    sessions: { before: before.sessions.length, after: after.sessions.length },
    pilots: { before: before.pilotCount, after: after.pilotCount },
    sharedParticipants: [...people(after)].filter((p) => inBefore.has(p))
      .length,
    few: SIDES.filter((side) => sides[side].sessions.length < FEW_PER_SIDE),
  };
}

/**
 * One line per thing worth knowing, in this order: pilot sessions left out,
 * participants recorded in both versions, questionnaires asked in one
 * version, the evaluator's own questionnaires, then sides with no or few sessions. A side with no sessions says
 * so in place of the few line.
 */
export function noticeLines(
  notes: ComparisonNotes,
  onlyOneSide: OneSided[],
  own: OwnQuestionnaire[] = [],
): string[] {
  const lines: string[] = [];
  for (const side of SIDES) {
    const n = notes.pilots[side];
    if (n > 0) {
      lines.push(
        n === 1
          ? `1 pilot session in ${SIDE_NAMES[side]} is left out, as on the Analytics page.`
          : `${n} pilot sessions in ${SIDE_NAMES[side]} are left out, as on the Analytics page.`,
      );
    }
  }
  const shared = notes.sharedParticipants;
  if (shared > 0) {
    lines.push(
      `${shared === 1 ? "1 participant was" : `${shared} participants were`} recorded in both versions. They had seen the tasks before, and the intervals treat the two groups as different people.`,
    );
  }
  for (const q of onlyOneSide) {
    lines.push(
      `${q.name} was asked only in ${SIDE_NAMES[q.side]}, so it is not compared.`,
    );
  }
  lines.push(...own.map(ownLine));
  for (const side of SIDES) {
    if (notes.sessions[side] === 0) {
      lines.push(`No completed sessions in ${SIDE_NAMES[side]} yet.`);
    }
  }
  const few = notes.few.filter((side) => notes.sessions[side] > 0);
  if (few.length > 0) {
    lines.push(
      `Fewer than ${FEW_PER_SIDE} completed sessions in ${few.map((side) => SIDE_NAMES[side]).join(" and ")}, so the intervals are wide.`,
    );
  }
  return lines;
}

/**
 * Decimals shown for each measure, on the page and in the CSV alike: for
 * the sides' values, and for the change and its interval.
 */
const DECIMALS: Record<
  ComparisonRow["measure"],
  { value: number; change: number }
> = {
  completion: { value: 0, change: 0 },
  time: { value: 1, change: 0 },
  errors: { value: 1, change: 1 },
  actions: { value: 1, change: 1 },
  seq: { value: 1, change: 1 },
  sus: { value: 1, change: 1 },
  tlx: { value: 1, change: 1 },
  ueq_pragmatic: { value: 2, change: 2 },
  ueq_hedonic: { value: 2, change: 2 },
  ueq_overall: { value: 2, change: 2 },
};

/** The unit of a change: after each number (time), or once at the end (completion). */
const CHANGE_UNIT: Partial<
  Record<ComparisonRow["measure"], { each: string; end: string }>
> = {
  completion: { each: "", end: " pts" },
  time: { each: "%", end: "" },
};

const MINUS = "\u2212";

/**
 * Below this, a change or an end of its interval is float noise, such as
 * −1e-12 from summing the same values in another order: no change at all.
 */
const NOISE = 1e-9;

const isNoise = (value: number) => Math.abs(value) < NOISE;

/**
 * A change or an end of its interval with "+" or "−" (U+2212); halves round
 * away from zero on either side of it. No change, or float noise, has no
 * direction and so no sign: "0", or "0.00" on the UEQ-S scales, which keep
 * their two decimals. A real value keeps its sign even when it rounds to
 * zero ("+0 pts", "−0%"), because the reading rests on the unrounded ends
 * and the text must not put 0 inside an interval the reading says excludes it.
 */
function signed(value: number, decimals: number): string {
  if (isNoise(value)) return decimals === 2 ? "0.00" : "0";
  return (value < 0 ? MINUS : "+") + Math.abs(value).toFixed(decimals);
}

function shownChange(row: ComparisonRow): boolean {
  return row.reading !== "too_few" && row.change != null;
}

/** The change as the page writes it, or "" for a row read Too few to tell. */
export function changeText(row: ComparisonRow): string {
  if (!shownChange(row)) return "";
  const unit = CHANGE_UNIT[row.measure] ?? { each: "", end: "" };
  return (
    signed(row.change!, DECIMALS[row.measure].change) + unit.each + unit.end
  );
}

/**
 * The 95% interval of the change as the page writes it, or "" when there is
 * none to show: Too few to tell, or no spread on either side.
 */
export function intervalText(row: ComparisonRow): string {
  if (!shownChange(row) || row.low == null || row.high == null) return "";
  const unit = CHANGE_UNIT[row.measure] ?? { each: "", end: "" };
  const end = (v: number) =>
    signed(v, DECIMALS[row.measure].change) + unit.each;
  return `${end(row.low)} to ${end(row.high)}${unit.end}`;
}

/**
 * The unit after a side's value. Seconds as elsewhere in the app ("45.2s");
 * the other measures are plain scores, whose range is in `MEASURES`.
 */
const VALUE_UNIT: Partial<Record<ComparisonRow["measure"], string>> = {
  completion: "%",
  time: "s",
};

/**
 * A side's value as the page writes it, or "" for a side with no value.
 * Rounded as the CSV rounds it, with "−" (U+2212) before a negative value
 * (UEQ-S runs from −3 to +3) and no sign before a positive one: a value is
 * not a change. One that rounds to zero is an unsigned zero.
 */
export function valueText(
  measure: ComparisonRow["measure"],
  value: number | null,
): string {
  const decimals = DECIMALS[measure].value;
  const r = rounded(value, decimals);
  if (r == null) return "";
  return (
    (r < 0 ? MINUS : "") +
    Math.abs(r).toFixed(decimals) +
    (VALUE_UNIT[measure] ?? "")
  );
}

const READING_TEXT: Record<Reading, string> = {
  better: "Better after",
  worse: "Worse after",
  unclear: "No clear difference",
  too_few: "Too few to tell",
};

export function readingText(reading: Reading): string {
  return READING_TEXT[reading];
}

const TASK_MEASURES: readonly TaskMeasure[] = [
  "completion",
  "time",
  "errors",
  "actions",
  "seq",
];

/**
 * The unit column. Where the change is in another unit than the sides'
 * values, it says so, so that a time change of −37 is not read as seconds.
 * The UEQ-S range takes a plain "-": the page's typographic minus has no
 * place in a file that spreadsheets and R read.
 */
const CSV_UEQ_RANGE = "-3 to +3";
const CSV_UNITS: Partial<Record<ComparisonRow["measure"], string>> = {
  completion: "% (change in points)",
  time: "s (change in %)",
  ueq_pragmatic: CSV_UEQ_RANGE,
  ueq_hedonic: CSV_UEQ_RANGE,
  ueq_overall: CSV_UEQ_RANGE,
};

/**
 * Rounded as the page shows it, as a plain number with no sign of its own:
 * float noise is 0, and so is a value that rounds to −0.
 */
function rounded(value: number | null, decimals: number): number | null {
  if (value == null) return null;
  if (isNoise(value)) return 0;
  const r = Number(value.toFixed(decimals));
  return r === 0 ? 0 : r;
}

function csvRow(section: "questionnaire" | "task", row: ComparisonRow): Cell[] {
  const decimals = DECIMALS[row.measure];
  const shown = shownChange(row);
  const change = (v: number | null) =>
    shown ? rounded(v, decimals.change) : null;
  return [
    section,
    MEASURES[row.measure].label,
    row.pair?.before.name ?? null,
    row.pair?.after.name ?? null,
    row.pair?.by ?? null,
    CSV_UNITS[row.measure] ?? MEASURES[row.measure].unit,
    row.nBefore,
    rounded(row.before, decimals.value),
    row.nAfter,
    rounded(row.after, decimals.value),
    change(row.change),
    change(row.low),
    change(row.high),
    row.reading,
    MEASURES[row.measure].method,
  ];
}

/**
 * Every row of the page as one table for a CSV: the questionnaires first,
 * then each pair of tasks on completion, time, errors, actions and ease.
 * Numbers are plain and rounded as the page shows them; a row read Too few
 * to tell has no change and no interval, and `reading` holds the value.
 */
export function comparisonTable(
  before: ComparisonSide,
  after: ComparisonSide,
  match: TaskMatch,
): ExportTable {
  const rows: Cell[][] = compareQuestionnaires(before, after).rows.map((r) =>
    csvRow("questionnaire", r),
  );
  for (const pair of match.pairs) {
    for (const measure of TASK_MEASURES) {
      rows.push(
        csvRow(
          "task",
          compareTask(pair, before.sessions, after.sessions, measure),
        ),
      );
    }
  }
  return {
    headers: [
      "section",
      "measure",
      "task_before",
      "task_after",
      "paired_by",
      "unit",
      "n_before",
      "before",
      "n_after",
      "after",
      "change",
      "ci_low",
      "ci_high",
      "reading",
      "method",
    ],
    rows,
  };
}
