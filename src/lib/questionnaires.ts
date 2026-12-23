// The closing questionnaires of a session, in the order they are asked (the
// participant's link and the evaluator's cockpit read the same queue), and
// their scores across the sessions of a study.

import {
  customKey,
  describeScoring,
  earlierVersions,
  scoreCustom,
  scoreRange,
  toInstrumentDef,
  versionState,
  type ScoreRange,
} from "@/lib/custom-instruments";
import {
  INSTRUMENTS,
  scoreTlx,
  scoreUeqS,
  type InstrumentAnswerRow,
  type InstrumentDef,
  type InstrumentKey,
} from "@/lib/instruments";
import { boundedInterval95, mean, type ConfidenceInterval } from "@/lib/stats";
import type { CustomInstrument, QuestionnaireScoring } from "@/types/database";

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

/**
 * The union by id, archived included. A template page's own copy has only the
 * active ones; each session carries all. Of two copies read at different times
 * the later state is kept: the higher revision, then the archived one.
 */
export function customDefinitionsOf(
  template: { custom_instruments?: CustomInstrument[] } | null | undefined,
  sessions: readonly { templates?: { custom_instruments?: CustomInstrument[] } | null }[],
): CustomInstrument[] {
  const byId = new Map<string, CustomInstrument>();
  for (const carrier of [template, ...sessions.map((s) => s.templates)]) {
    for (const c of carrier?.custom_instruments ?? []) {
      const kept = byId.get(c.id);
      if (
        !kept ||
        c.revision > kept.revision ||
        (c.revision === kept.revision && c.archived_at && !kept.archived_at)
      ) {
        byId.set(c.id, c);
      }
    }
  }
  return [...byId.values()];
}

export interface QuestionnaireScorer {
  key: string;
  name: string;
  own: boolean;
  /** Archived, and a later version replaced it. */
  earlierVersion: boolean;
  /** Archived, and nothing replaced it. */
  noLongerAsked: boolean;
  /** Set for an own one: the language of its words, and when this version was written. */
  language?: "en" | "pt";
  writtenAt?: string;
  /** A standard one the template does not ask: listed only if a session answered it. */
  notAsked?: boolean;
  scoring: QuestionnaireScoring;
  range: ScoreRange;
  scoreLabel: string;
  /** Null unless the rows hold an answer to every item. */
  score(
    rows: readonly InstrumentAnswerRow[],
  ): { overall: number; subscales: { name: string; score: number; range?: ScoreRange }[] } | null;
}

const STANDARD: Record<
  InstrumentKey,
  Pick<QuestionnaireScorer, "name" | "range" | "scoreLabel" | "score">
> = {
  nasa_tlx: {
    name: "NASA-TLX",
    range: { low: 0, high: 100 },
    scoreLabel: "Raw TLX, 0 to 100",
    score: (rows) => {
      const tlx = scoreTlx([...rows]);
      return (
        tlx && {
          overall: tlx.overall,
          subscales: tlx.subscales.map((s) => ({ name: s.label, score: s.score })),
        }
      );
    },
  },
  ueq_s: {
    name: "UEQ-S",
    range: { low: -3, high: 3 },
    scoreLabel: "average, -3 to +3",
    score: (rows) => {
      const ueq = scoreUeqS([...rows]);
      return (
        ueq && {
          overall: ueq.overall,
          subscales: [
            { name: "Pragmatic quality", score: ueq.pragmatic },
            { name: "Hedonic quality", score: ueq.hedonic },
          ],
        }
      );
    },
  },
};

function ownScorer(c: CustomInstrument): QuestionnaireScorer {
  const state = versionState(c);
  return {
    key: customKey(c.id),
    name: c.name,
    own: true,
    earlierVersion: state === "earlier",
    noLongerAsked: state === "removed",
    language: c.language,
    writtenAt: c.created_at,
    scoring: c.scoring,
    range: scoreRange(c, c.items.length),
    scoreLabel: describeScoring(c, c.items.length),
    score: (rows) => scoreCustom(c, rows),
  };
}

/**
 * The questionnaires a study's results list: NASA-TLX and UEQ-S when the
 * template asks them or `rows`, the answers of all its sessions, hold them;
 * then each own version that is active or answered. The active ones come first
 * and the removed ones after them, each followed by its earlier versions.
 */
export function scorersFor(
  instruments: readonly string[] | null | undefined,
  custom: readonly CustomInstrument[],
  rows: readonly InstrumentAnswerRow[],
): QuestionnaireScorer[] {
  const answered = new Set(rows.map((r) => r.instrument));
  const standard = (Object.keys(STANDARD) as InstrumentKey[])
    .filter((key) => instruments?.includes(key) || answered.has(key))
    .map((key) => ({
      key,
      own: false,
      earlierVersion: false,
      noLongerAsked: false,
      notAsked: !instruments?.includes(key),
      scoring: "mean" as const,
      ...STANDARD[key],
    }));

  const inOrder = [...custom].sort(
    (a, b) => a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at),
  );
  // The last version of each: in force, or removed with nothing in its place.
  const last = [
    ...inOrder.filter((c) => !c.archived_at),
    ...inOrder.filter((c) => c.archived_at && !c.superseded_by),
  ];
  const chains = last.flatMap((c) => [c, ...earlierVersions(c.id, inOrder)]);
  const own = [...new Set([...chains, ...inOrder])].filter(
    (c) => !c.archived_at || answered.has(customKey(c.id)),
  );

  return [...standard, ...own.map(ownScorer)];
}

export interface QuestionnaireSummary {
  key: string;
  name: string;
  own: boolean;
  earlierVersion: boolean;
  noLongerAsked: boolean;
  language?: "en" | "pt";
  writtenAt?: string;
  scoring: QuestionnaireScoring;
  /** The sessions that answered every item. */
  n: number;
  mean: number | null;
  ci: ConfidenceInterval | null;
  range: ScoreRange;
  scoreLabel: string;
  subscales: { name: string; mean: number; range?: ScoreRange }[];
}

/** One row per scorer. A session that answered two versions counts once in each. */
export function summarizeQuestionnaires(
  scorers: readonly QuestionnaireScorer[],
  sessions: readonly { instrument_answers?: readonly InstrumentAnswerRow[] | null }[],
): QuestionnaireSummary[] {
  return scorers.flatMap(({ score, notAsked, ...questionnaire }) => {
    const scores = sessions.flatMap((s) => score(s.instrument_answers ?? []) ?? []);
    if (notAsked && scores.length === 0) return [];
    const overall = scores.map((s) => s.overall);
    return {
      ...questionnaire,
      n: scores.length,
      mean: overall.length > 0 ? mean(overall) : null,
      ci: boundedInterval95(overall, questionnaire.range.low, questionnaire.range.high),
      // Every score of one questionnaire has the same subscales, in the same order.
      subscales: (scores[0]?.subscales ?? []).map(({ name, range }, i) => ({
        name,
        range,
        mean: mean(scores.map((s) => s.subscales[i].score)),
      })),
    };
  });
}
