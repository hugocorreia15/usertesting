// @vitest-environment node
import { describe, it, expect } from "vitest";
import type { CustomInstrument, CustomItem } from "@/types/database";
import {
  LANGUAGE_DEFAULTS,
  SCALE_PRESETS,
  customIdOf,
  customKey,
  definitionChanged,
  describeScoring,
  earlierVersions,
  emptyDefinition,
  followVersions,
  formatScore,
  normalizeDefinition,
  scoreCustom,
  scoreRange,
  scoredValue,
  switchLanguage,
  toInstrumentDef,
  validateDefinition,
  versionState,
} from "../custom-instruments";

const item = (number: number, text: string, reversed: boolean, subscale: string | null): CustomItem => ({
  number, text, reversed, subscale, low_anchor: null, high_anchor: null,
});

const A: CustomInstrument = {
  id: "c1",
  template_id: "t1",
  sort_order: 0,
  revision: 3,
  archived_at: null,
  superseded_by: null,
  created_at: "2026-01-01T00:00:00Z",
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

const rows = (key: string, scores: number[]) =>
  scores.map((score, i) => ({ instrument: key, item_number: i + 1, score }));

const withItem = (index: number, patch: Partial<CustomItem>): CustomInstrument => ({
  ...A,
  items: A.items.map((it, i) => (i === index ? { ...it, ...patch } : it)),
});

const ITEM_KEYS = ["number", "text", "reversed", "subscale", "low_anchor", "high_anchor"];

describe("keys and presets", () => {
  it("builds and reads a custom key", () => {
    expect(customKey("c1")).toBe("custom:c1");
    expect(customIdOf("custom:c1")).toBe("c1");
    expect(customIdOf("nasa_tlx")).toBeNull();
    expect(customIdOf("custom:")).toBeNull();
  });

  it("offers three scales", () => {
    expect(SCALE_PRESETS).toEqual([
      { min: 1, max: 5, label: "1 to 5" },
      { min: 1, max: 7, label: "1 to 7" },
      { min: 0, max: 10, label: "0 to 10" },
    ]);
  });

  it("has the default wording of both languages", () => {
    expect(LANGUAGE_DEFAULTS).toEqual({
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
    });
  });

  it("starts with two blank items, 1 to 5, mean", () => {
    expect(emptyDefinition("pt")).toStrictEqual({
      name: "",
      instructions: LANGUAGE_DEFAULTS.pt.instructions,
      source: null,
      language: "pt",
      scale_min: 1,
      scale_max: 5,
      low_anchor: LANGUAGE_DEFAULTS.pt.low_anchor,
      high_anchor: LANGUAGE_DEFAULTS.pt.high_anchor,
      scoring: "mean",
      items: [item(1, "", false, null), item(2, "", false, null)],
    });
  });
});

describe("scoring", () => {
  it("averages, reversing items, with subscales in the order of their first item", () => {
    expect(scoreCustom(A, rows("custom:c1", [5, 1, 4, 2]))).toEqual({
      overall: 4.5,
      range: { low: 1, high: 5 },
      subscales: [
        { name: "Finding", score: 5, items: 2, range: { low: 1, high: 5 } },
        { name: "Trust", score: 4, items: 2, range: { low: 1, high: 5 } },
      ],
    });
  });

  it("totals when asked to", () => {
    const sum = scoreCustom({ ...A, scoring: "sum" }, rows("custom:c1", [5, 1, 4, 2]));
    expect(sum?.overall).toBe(18);
    expect(sum?.subscales.map((s) => [s.score, s.range])).toEqual([
      [10, { low: 2, high: 10 }],
      [8, { low: 2, high: 10 }],
    ]);
    expect(scoreRange({ ...A, scoring: "sum" }, 4)).toEqual({ low: 4, high: 20 });
  });

  it("gives totals and subscale ranges on a scale that starts at 0", () => {
    const d: CustomInstrument = { ...A, scale_min: 0, scale_max: 10, scoring: "sum" };
    const score = scoreCustom(d, rows("custom:c1", [0, 0, 3, 3]));
    expect(score).toMatchObject({ overall: 20, range: { low: 0, high: 40 } });
    expect(score?.subscales).toEqual([
      { name: "Finding", score: 10, items: 2, range: { low: 0, high: 20 } },
      { name: "Trust", score: 10, items: 2, range: { low: 0, high: 20 } },
    ]);
  });

  it("leaves an item without a subscale out of every subscale", () => {
    const score = scoreCustom(withItem(3, { subscale: null }), rows("custom:c1", [5, 1, 4, 2]));
    expect(score?.subscales[1]).toMatchObject({ name: "Trust", score: 4, items: 1 });
    expect(score?.overall).toBe(4.5);
  });

  it("reverses on a scale that starts at 0", () => {
    expect(scoredValue({ scale_min: 0, scale_max: 10 }, { reversed: true }, 3)).toBe(7);
    expect(scoredValue({ scale_min: 0, scale_max: 10 }, { reversed: true }, 0)).toBe(10);
    expect(scoredValue({ scale_min: 0, scale_max: 10 }, { reversed: false }, 3)).toBe(3);
  });

  it("counts an answer of 0 as an answer", () => {
    const zero = scoreCustom({ ...A, scale_min: 0, scale_max: 10 }, rows("custom:c1", [0, 0, 3, 3]));
    // Reversed items: 0 counts as 10, 3 as 7.
    expect(zero?.overall).toBe(5);
  });

  it("gives no score for incomplete or impossible answers", () => {
    expect(scoreCustom(A, rows("custom:c1", [5, 1, 4]))).toBeNull();
    expect(scoreCustom(A, rows("custom:c1", [5, 1, 4, 6]))).toBeNull();
    expect(scoreCustom(A, rows("custom:c1", [5, 1, 4, 0]))).toBeNull();
    expect(scoreCustom(A, rows("custom:c1", [5, 1, 4, 2.5]))).toBeNull();
  });

  it("reads only the rows of its own key", () => {
    const all = [...rows("custom:other", [1, 1, 1, 1]), ...rows("custom:c1", [5, 1, 4, 2])];
    expect(scoreCustom(A, all)?.overall).toBe(4.5);
  });

  it("says how it is scored", () => {
    expect(describeScoring(A, 4)).toBe("average, scale 1 to 5");
    expect(describeScoring({ ...A, scoring: "sum" }, 4)).toBe("total, 4 to 20");
    expect(formatScore(4.5, "mean")).toBe("4.50");
    expect(formatScore(18, "sum")).toBe("18");
  });
});

describe("validateDefinition", () => {
  it("accepts the fixture and an item that has only its own two end labels", () => {
    expect(validateDefinition(A)).toEqual([]);
    expect(validateDefinition(withItem(0, { text: "", low_anchor: "hard", high_anchor: "easy" }))).toEqual([]);
  });

  it("accepts the limits", () => {
    expect(
      validateDefinition({
        ...withItem(0, { text: "x".repeat(300), subscale: "y".repeat(60) }),
        name: "n".repeat(120),
        instructions: "i".repeat(1000),
        source: "s".repeat(300),
        low_anchor: "l".repeat(60),
        scale_min: 0,
        scale_max: 10,
      }),
    ).toEqual([]);
    expect(validateDefinition({ ...A, items: Array.from({ length: 50 }, () => A.items[0]) })).toEqual([]);
  });

  const bad: [string, CustomInstrument, string | number][] = [
    ["an empty name", { ...A, name: "  " }, "name"],
    ["a name of 121", { ...A, name: "n".repeat(121) }, "name"],
    ["one item", { ...A, items: A.items.slice(0, 1) }, "items"],
    ["51 items", { ...A, items: Array.from({ length: 51 }, () => A.items[0]) }, "items"],
    ["an item with nothing to ask", withItem(1, { text: " " }), 2],
    ["one end label of its own", withItem(2, { low_anchor: "hard" }), 3],
    ["an end label of 61", withItem(0, { low_anchor: "l".repeat(61), high_anchor: "easy" }), 1],
    ["scale 1 to 12", { ...A, scale_max: 12 }, "scale"],
    ["scale 2 to 5", { ...A, scale_min: 2 }, "scale"],
    ["a scale of one point", { ...A, scale_max: 1 }, "scale"],
    ["a scale that is not whole", { ...A, scale_max: 4.5 }, "scale"],
    ["an empty high_anchor", { ...A, high_anchor: "" }, "anchors"],
    ["item text of 301", withItem(3, { text: "x".repeat(301) }), 4],
    ["a subscale of 61", withItem(0, { subscale: "y".repeat(61) }), 1],
    ["instructions of 1001", { ...A, instructions: "i".repeat(1001) }, "instructions"],
    ["a source of 301", { ...A, source: "s".repeat(301) }, "source"],
  ];

  it.each(bad)("reports %s once, as a sentence", (_, definition, where) => {
    const issues = validateDefinition(definition);
    expect(issues).toHaveLength(1);
    expect(issues[0].where).toBe(where);
    expect(issues[0].message).toMatch(/^[A-Z].*\.$/);
    expect(issues[0].message).not.toContain("\u2014");
  });
});

describe("normalizeDefinition and definitionChanged", () => {
  it("trims, empties to null, renumbers and keeps exactly the definition's keys", () => {
    const loose = {
      ...A,
      name: "  Confidence  ",
      instructions: "  ",
      source: "",
      low_anchor: " No ",
      items: [
        { number: 7, text: " First ", reversed: false, low_anchor: "", high_anchor: " " },
        { ...A.items[1], number: 9, subscale: " Finding " },
      ] as CustomItem[],
    };
    const n = normalizeDefinition(loose);
    expect(n.name).toBe("Confidence");
    expect(n.instructions).toBeNull();
    expect(n.source).toBeNull();
    expect(n.low_anchor).toBe("No");
    expect(n.items[0]).toStrictEqual(item(1, "First", false, null));
    expect(Object.keys(n.items[0])).toEqual(ITEM_KEYS);
    expect(n.items[1].number).toBe(2);
    expect(n.items[1].subscale).toBe("Finding");
    expect(Object.keys(n)).toEqual([
      "name", "instructions", "source", "language", "scale_min", "scale_max",
      "low_anchor", "high_anchor", "scoring", "items",
    ]);
    expect(normalizeDefinition(n)).toStrictEqual(n);
  });

  it("takes an item without a reversed flag as not reversed", () => {
    const loose = withItem(0, { reversed: undefined });
    expect(normalizeDefinition(loose).items[0].reversed).toBe(false);
    expect(definitionChanged(A, loose)).toBe(false);
  });

  it("ignores the order of an item's keys and keys the editor adds", () => {
    const stored: CustomInstrument = {
      ...A,
      // jsonb returns keys by length, then by bytes.
      items: A.items.map((i) => ({
        text: i.text,
        number: i.number,
        reversed: i.reversed,
        subscale: i.subscale,
        low_anchor: i.low_anchor,
        high_anchor: i.high_anchor,
      })),
    };
    const edited: CustomInstrument = {
      ...A,
      items: A.items.map((i) => ({ ...i, clientKey: `k${i.number}` })),
    };
    expect(definitionChanged(stored, edited)).toBe(false);
  });

  it("sees changes to wording and scoring only", () => {
    expect(definitionChanged(A, normalizeDefinition(A))).toBe(false);
    expect(definitionChanged(A, withItem(0, { reversed: true }))).toBe(true);
    expect(definitionChanged(A, { ...A, scale_max: 7 })).toBe(true);
    const moved: CustomInstrument = { ...A, sort_order: 4, revision: 9, archived_at: "2026-02-01T00:00:00Z" };
    expect(definitionChanged(A, moved)).toBe(false);
  });

  it("replaces the defaults on a change of language and leaves edited wording", () => {
    const pt = switchLanguage({ ...A, high_anchor: "Completely" }, "pt");
    expect(pt.language).toBe("pt");
    expect(pt.instructions).toBe(LANGUAGE_DEFAULTS.pt.instructions);
    expect(pt.low_anchor).toBe(LANGUAGE_DEFAULTS.pt.low_anchor);
    expect(pt.high_anchor).toBe("Completely");
    expect(switchLanguage({ ...A, instructions: null }, "pt").instructions).toBeNull();
  });
});

describe("toInstrumentDef", () => {
  it("presents the questionnaire as an instrument", () => {
    const def = toInstrumentDef(withItem(0, { low_anchor: "hard", high_anchor: "easy" }));
    expect(def).toMatchObject({
      key: "custom:c1",
      name: A.name,
      description: A.instructions,
      min: 1,
      max: 5,
      step: 1,
      textLang: "en",
      revision: 3,
    });
    expect(def.items[0]).toEqual({ number: 1, prompt: A.items[0].text, lowAnchor: "hard", highAnchor: "easy" });
    expect(def.items[1]).toMatchObject({ lowAnchor: A.low_anchor, highAnchor: A.high_anchor });
    expect(toInstrumentDef({ ...A, instructions: null }).description).toBe("");
    const blank = toInstrumentDef(withItem(0, { low_anchor: "", high_anchor: "" }));
    expect(blank.items[0]).toMatchObject({ lowAnchor: A.low_anchor, highAnchor: A.high_anchor });
  });
});

describe("versions", () => {
  const v = (id: string, next: string | null) => ({
    id,
    superseded_by: next,
    archived_at: next ? "2026-01-02T00:00:00Z" : null,
  });
  const line = [v("v1", "v2"), v("v2", "v3"), v("v3", null)];

  it("lists earlier versions nearest first and stops at a loop", () => {
    expect(earlierVersions("v3", line).map((x) => x.id)).toEqual(["v2", "v1"]);
    expect(earlierVersions("v1", line)).toEqual([]);
    expect(earlierVersions("a", [v("a", "b"), v("b", "a")]).map((x) => x.id)).toEqual(["b"]);
  });

  it("moves a row to the version in force", () => {
    expect(followVersions([{ id: "v1", sort_order: 0 }], line)).toEqual([{ id: "v3", sort_order: 0 }]);
    expect(followVersions([{ id: "v1" }, { id: "v3" }], line).map((r) => r.id)).toEqual(["v1", "v3"]);
    expect(followVersions([{ id: "v1" }, { id: "v2" }], line).map((r) => r.id)).toEqual(["v3", "v2"]);
    expect(followVersions([{ id: "v3" }, { id: "v1" }], line).map((r) => r.id)).toEqual(["v3", "v1"]);
  });

  it("never returns one id twice", () => {
    const ids = (sent: string[]) => followVersions(sent.map((id) => ({ id })), line).map((r) => r.id);
    expect(ids(["v1", "v2", "v3"])).toEqual(["v1", "v2", "v3"]);
    expect(ids(["v2", "v1"])).toEqual(["v3", "v1"]);
    expect(ids(["v1", "v1"])).toEqual(["v3", "v1"]);
  });

  it("leaves a row whose chain ends nowhere, and a new row", () => {
    const gone = { id: "g", superseded_by: null, archived_at: "2026-01-02T00:00:00Z" };
    expect(followVersions([{ id: "g" }], [gone])).toEqual([{ id: "g" }]);
    expect(followVersions([{ id: "a" }], [v("a", "b"), v("b", "a")])).toEqual([{ id: "a" }]);
    expect(followVersions([{ id: "v1" }], [v("v1", "missing")])).toEqual([{ id: "v1" }]);
    const fresh: { id?: string; name: string } = { name: "new" };
    expect(followVersions([fresh], line)).toEqual([{ name: "new" }]);
  });
});

describe("versionState", () => {
  it.each([
    ["current", null, null],
    ["earlier", "2026-02-01T00:00:00Z", "b"],
    ["removed", "2026-02-01T00:00:00Z", null],
  ])("is %s", (state, archived_at, superseded_by) => {
    expect(versionState({ archived_at, superseded_by })).toBe(state);
  });
});
