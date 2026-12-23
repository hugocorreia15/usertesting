import { LANGUAGE_DEFAULTS, customKey } from "@/lib/custom-instruments";
import type { CustomInstrument, CustomItem, InstrumentAnswer } from "@/types";

/** The invented questionnaire of the ticket app, for the tests of the session pages. */
const item = (number: number, text: string, reversed: boolean, subscale: string | null): CustomItem => ({
  number, text, reversed, subscale, low_anchor: null, high_anchor: null,
});

/** The version in force. Answers 5, 1, 4, 2 score 4.50, Finding 5.00 and Trust 4.00. */
export const confidence: CustomInstrument = {
  id: "c2",
  template_id: "t1",
  sort_order: 0,
  // As the database gives one: a random number, not 1.
  revision: 48213,
  archived_at: null,
  superseded_by: null,
  created_at: "2026-01-02T00:00:00Z",
  name: "Confidence with the ticket app",
  instructions: LANGUAGE_DEFAULTS.en.instructions,
  source: null,
  language: "en",
  scale_min: 1,
  scale_max: 5,
  low_anchor: LANGUAGE_DEFAULTS.en.low_anchor,
  high_anchor: LANGUAGE_DEFAULTS.en.high_anchor,
  scoring: "mean",
  items: [
    item(1, "I could find the ticket I needed.", false, "Finding"),
    item(2, "Getting to the right ticket took too many steps.", true, "Finding"),
    item(3, "I knew how much I would pay before paying.", false, "Trust"),
    item(4, "I was unsure whether my ticket was valid.", true, "Trust"),
  ],
};

/** The version `confidence` replaced. */
export const earlierConfidence: CustomInstrument = {
  ...confidence,
  id: "c1",
  revision: 977,
  archived_at: "2026-01-02T00:00:00Z",
  superseded_by: confidence.id,
  items: confidence.items.map((i) => (i.number === 2 ? { ...i, text: "Finding the ticket was slow." } : i)),
};

/** Answers to items 1, 2, 3 and so on. */
export const answersTo = (d: Pick<CustomInstrument, "id" | "revision">, scores: number[]): InstrumentAnswer[] =>
  scores.map((score, i) => ({
    id: `${d.id}-a${i + 1}`,
    session_id: "s1",
    instrument: customKey(d.id),
    custom_instrument_id: d.id,
    custom_revision: d.revision,
    item_number: i + 1,
    score,
    created_at: "2026-03-12T10:00:00.000Z",
  }));
