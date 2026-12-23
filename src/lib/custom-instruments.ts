// Questionnaires an evaluator writes: what may be saved, how answers are
// scored and how one version follows another. They are answered through the
// same instrument_answers rows as NASA-TLX and UEQ-S, under `custom:<id>`.

import type {
  CustomInstrument,
  CustomInstrumentDefinition,
  CustomItem,
  QuestionnaireScoring,
} from "@/types/database";
import type { InstrumentAnswerRow, InstrumentDef } from "@/lib/instruments";

export type CustomKey = `custom:${string}`;

const PREFIX = "custom:";

export function customKey(id: string): CustomKey {
  return `custom:${id}`;
}

export function customIdOf(key: string): string | null {
  return key.startsWith(PREFIX) ? key.slice(PREFIX.length) || null : null;
}

export const SCALE_PRESETS: readonly { min: number; max: number; label: string }[] = [
  { min: 1, max: 5, label: "1 to 5" },
  { min: 1, max: 7, label: "1 to 7" },
  { min: 0, max: 10, label: "0 to 10" },
];

export const LANGUAGE_DEFAULTS: Record<
  "en" | "pt",
  { instructions: string; low_anchor: string; high_anchor: string }
> = {
  en: {
    instructions: "Choose the answer that best matches your experience for each statement.",
    low_anchor: "Strongly disagree",
    high_anchor: "Strongly agree",
  },
  pt: {
    instructions: "Para cada afirmação, escolha a resposta que melhor corresponde à sua experiência.",
    low_anchor: "Discordo totalmente",
    high_anchor: "Concordo totalmente",
  },
};

function blankItem(number: number): CustomItem {
  return { number, text: "", reversed: false, subscale: null, low_anchor: null, high_anchor: null };
}

export function emptyDefinition(language: "en" | "pt"): CustomInstrumentDefinition {
  return {
    name: "",
    instructions: LANGUAGE_DEFAULTS[language].instructions,
    source: null,
    language,
    scale_min: 1,
    scale_max: 5,
    low_anchor: LANGUAGE_DEFAULTS[language].low_anchor,
    high_anchor: LANGUAGE_DEFAULTS[language].high_anchor,
    scoring: "mean",
    items: [blankItem(1), blankItem(2)],
  };
}

/** Changes the language, taking the default wording with it. Edited wording stays. */
export function switchLanguage(
  d: CustomInstrumentDefinition,
  to: "en" | "pt",
): CustomInstrumentDefinition {
  const from = LANGUAGE_DEFAULTS[d.language];
  const next = LANGUAGE_DEFAULTS[to];
  return {
    ...d,
    language: to,
    instructions: d.instructions === from.instructions ? next.instructions : d.instructions,
    low_anchor: d.low_anchor === from.low_anchor ? next.low_anchor : d.low_anchor,
    high_anchor: d.high_anchor === from.high_anchor ? next.high_anchor : d.high_anchor,
  };
}

const optional = (text: string | null | undefined): string | null => text?.trim() || null;

/** Trimmed, empty optional text as null, items 1 to n, exactly the six keys per item. */
export function normalizeDefinition(d: CustomInstrumentDefinition): CustomInstrumentDefinition {
  return {
    name: d.name.trim(),
    instructions: optional(d.instructions),
    source: optional(d.source),
    language: d.language,
    scale_min: d.scale_min,
    scale_max: d.scale_max,
    low_anchor: d.low_anchor.trim(),
    high_anchor: d.high_anchor.trim(),
    scoring: d.scoring,
    items: d.items.map((item, index) => ({
      number: index + 1,
      text: item.text.trim(),
      reversed: item.reversed ?? false,
      subscale: optional(item.subscale),
      low_anchor: optional(item.low_anchor),
      high_anchor: optional(item.high_anchor),
    })),
  };
}

/** True when the wording or the scoring differs. Every other field is ignored. */
export function definitionChanged(
  a: CustomInstrumentDefinition,
  b: CustomInstrumentDefinition,
): boolean {
  return JSON.stringify(normalizeDefinition(a)) !== JSON.stringify(normalizeDefinition(b));
}

export interface DefinitionIssue {
  where: "name" | "scale" | "anchors" | "items" | "instructions" | "source" | number;
  message: string;
}

/** Characters as the database counts them, so that an emoji is one. */
const length = (text: string | null) => [...(text ?? "")].length;

export function validateDefinition(d: CustomInstrumentDefinition): DefinitionIssue[] {
  const n = normalizeDefinition(d);
  const issues: DefinitionIssue[] = [];
  const add = (where: DefinitionIssue["where"], message: string) => issues.push({ where, message });

  if (!n.name) add("name", "Give the questionnaire a name.");
  else if (length(n.name) > 120) add("name", "The name can have at most 120 characters.");

  if (length(n.instructions) > 1000) {
    add("instructions", "The instructions can have at most 1000 characters.");
  }
  if (length(n.source) > 300) add("source", "The source can have at most 300 characters.");

  const steps = n.scale_max - n.scale_min;
  if (n.scale_min !== 0 && n.scale_min !== 1) {
    add("scale", "The scale has to start at 0 or 1.");
  } else if (!Number.isInteger(n.scale_max) || steps < 1 || steps > 10) {
    add("scale", "The scale has to go up in whole numbers, by 1 to 10 steps.");
  }

  if (!n.low_anchor || !n.high_anchor) {
    add("anchors", "Name both ends of the scale.");
  } else if (length(n.low_anchor) > 60 || length(n.high_anchor) > 60) {
    add("anchors", "An end label can have at most 60 characters.");
  }

  if (n.items.length < 2) add("items", "Write at least 2 items.");
  else if (n.items.length > 50) add("items", "A questionnaire can have at most 50 items.");

  for (const item of n.items) {
    const at = `Item ${item.number}`;
    if (!item.low_anchor !== !item.high_anchor) {
      add(item.number, `${at} needs both end labels of its own, or neither.`);
    } else if (!item.text && !item.low_anchor) {
      add(item.number, `${at} needs a text, or two end labels of its own.`);
    }
    if (length(item.text) > 300) add(item.number, `${at} can have at most 300 characters.`);
    if (length(item.subscale) > 60) {
      add(item.number, `${at} has a subscale name of more than 60 characters.`);
    }
    if (length(item.low_anchor) > 60 || length(item.high_anchor) > 60) {
      add(item.number, `${at} has an end label of more than 60 characters.`);
    }
  }
  return issues;
}

export interface ScoreRange {
  low: number;
  high: number;
}

export function scoredValue(
  d: Pick<CustomInstrumentDefinition, "scale_min" | "scale_max">,
  item: Pick<CustomItem, "reversed">,
  raw: number,
): number {
  return item.reversed ? d.scale_min + d.scale_max - raw : raw;
}

export function scoreRange(
  d: Pick<CustomInstrumentDefinition, "scale_min" | "scale_max" | "scoring">,
  itemCount: number,
): ScoreRange {
  const per = d.scoring === "sum" ? itemCount : 1;
  return { low: d.scale_min * per, high: d.scale_max * per };
}

export interface CustomScore {
  overall: number;
  range: ScoreRange;
  subscales: { name: string; score: number; items: number; range: ScoreRange }[];
}

/** Null unless every item has a whole answer on the scale. */
export function scoreCustom(
  d: CustomInstrument,
  rows: readonly InstrumentAnswerRow[],
): CustomScore | null {
  const key = customKey(d.id);
  const answers = new Map(
    rows.filter((r) => r.instrument === key).map((r) => [r.item_number, r.score]),
  );
  const all: number[] = [];
  const bySubscale = new Map<string, number[]>();
  for (const item of d.items) {
    const raw = answers.get(item.number);
    if (raw == null || !Number.isInteger(raw) || raw < d.scale_min || raw > d.scale_max) {
      return null;
    }
    const value = scoredValue(d, item, raw);
    all.push(value);
    if (item.subscale) {
      const values = bySubscale.get(item.subscale);
      if (values) values.push(value);
      else bySubscale.set(item.subscale, [value]);
    }
  }
  if (all.length === 0) return null;

  const score = (values: number[]) => {
    const total = values.reduce((sum, v) => sum + v, 0);
    return d.scoring === "sum" ? total : total / values.length;
  };
  return {
    overall: score(all),
    range: scoreRange(d, all.length),
    subscales: [...bySubscale].map(([name, values]) => ({
      name,
      score: score(values),
      items: values.length,
      range: scoreRange(d, values.length),
    })),
  };
}

export function describeScoring(
  d: Pick<CustomInstrumentDefinition, "scale_min" | "scale_max" | "scoring">,
  itemCount: number,
): string {
  const { low, high } = scoreRange(d, itemCount);
  return d.scoring === "sum" ? `total, ${low} to ${high}` : `average, scale ${low} to ${high}`;
}

export function formatScore(value: number, scoring: QuestionnaireScoring): string {
  return value.toFixed(scoring === "sum" ? 0 : 2);
}

export function toInstrumentDef(d: CustomInstrument): InstrumentDef {
  return {
    key: customKey(d.id),
    name: d.name,
    description: d.instructions ?? "",
    min: d.scale_min,
    max: d.scale_max,
    step: 1,
    textLang: d.language,
    revision: d.revision,
    items: d.items.map((item) => ({
      number: item.number,
      prompt: item.text,
      lowAnchor: item.low_anchor || d.low_anchor,
      highAnchor: item.high_anchor || d.high_anchor,
    })),
  };
}

type Version = Pick<CustomInstrument, "id" | "archived_at" | "superseded_by">;

/** Asked now, replaced by a later version, or removed with nothing in its place. */
export function versionState(
  v: Pick<Version, "archived_at" | "superseded_by">,
): "current" | "earlier" | "removed" {
  if (!v.archived_at) return "current";
  return v.superseded_by ? "earlier" : "removed";
}

/** Every version whose superseded_by chain leads to `id`, nearest first. Stops at a loop. */
export function earlierVersions<T extends Version>(id: string, all: readonly T[]): T[] {
  const seen = new Set([id]);
  const found: T[] = [];
  let targets = [id];
  while (targets.length > 0) {
    const next = all.filter(
      (v) => v.superseded_by != null && targets.includes(v.superseded_by) && !seen.has(v.id),
    );
    for (const v of next) seen.add(v.id);
    found.push(...next);
    targets = next.map((v) => v.id);
  }
  return found;
}

/** Where the superseded_by chain from `id` ends. Null for a loop or a missing row. */
export function lastVersion<T extends Version>(id: string, byId: ReadonlyMap<string, T>): T | null {
  const seen = new Set<string>();
  let current = byId.get(id);
  while (current?.superseded_by && !seen.has(current.id)) {
    seen.add(current.id);
    current = byId.get(current.superseded_by);
  }
  return current && !current.superseded_by ? current : null;
}

/** The active version an archived one was replaced by, if its chain reaches one. */
function versionInForce(id: string, byId: ReadonlyMap<string, Version>): string | null {
  const seen = new Set<string>();
  let current = byId.get(id);
  while (current?.archived_at && current.superseded_by && !seen.has(current.id)) {
    seen.add(current.id);
    current = byId.get(current.superseded_by);
  }
  return current && !current.archived_at ? current.id : null;
}

/**
 * The rows of an open form, each under the id of the version in force. A row
 * with an active id keeps it. An archived id is followed along superseded_by to
 * an active row, unless another row of the form holds that id or has already
 * moved to it, or the chain ends elsewhere: then the row keeps the id it came
 * with. No id is given to two rows.
 */
export function followVersions<R extends { id?: string }>(
  incoming: readonly R[],
  stored: readonly Version[],
): R[] {
  const byId = new Map(stored.map((v) => [v.id, v]));
  const taken = new Set(
    incoming.flatMap((row) => (row.id && !byId.get(row.id)?.archived_at ? [row.id] : [])),
  );
  return incoming.map((row) => {
    if (!row.id) return row;
    const target = versionInForce(row.id, byId);
    if (!target || taken.has(target)) return row;
    taken.add(target);
    return { ...row, id: target };
  });
}
