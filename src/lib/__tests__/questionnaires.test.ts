import { describe, expect, it } from "vitest";
import {
  administeredDefs,
  customDefinitionsOf,
  defAnswered,
  nextDef,
  scorersFor,
  submitFailure,
  summarizeQuestionnaires,
} from "../questionnaires";
import type { CustomInstrument } from "@/types/database";

function custom(id: string, over: Partial<CustomInstrument> = {}): CustomInstrument {
  return {
    id,
    template_id: "t",
    name: `Ticket app ${id}`,
    instructions: null,
    source: null,
    language: "en",
    scale_min: 1,
    scale_max: 5,
    low_anchor: "Strongly disagree",
    high_anchor: "Strongly agree",
    scoring: "mean",
    items: [
      { number: 1, text: "Buying a ticket was quick.", reversed: false, subscale: null, low_anchor: null, high_anchor: null },
      { number: 2, text: "I knew which fare to pick.", reversed: false, subscale: null, low_anchor: null, high_anchor: null },
    ],
    sort_order: 0,
    revision: 1,
    archived_at: null,
    superseded_by: null,
    created_at: "2026-12-01T00:00:00Z",
    ...over,
  };
}

const ARCHIVED = { archived_at: "2026-12-02T00:00:00Z" };
const row = (instrument: string, item_number: number) => ({ instrument, item_number, score: 3 });
const versions = [
  custom("v1", { ...ARCHIVED, superseded_by: "v2" }),
  custom("v2", { ...ARCHIVED, superseded_by: "v3" }),
  custom("v3"),
];
const keys = (defs: { key: string }[]) => defs.map((d) => d.key);

describe("administeredDefs", () => {
  it("lists NASA-TLX and UEQ-S in the template's order, then the own ones by sort_order", () => {
    const all = [custom("b", { sort_order: 1 }), custom("a", { sort_order: 0 }), custom("c", ARCHIVED)];
    expect(keys(administeredDefs(["sus", "ueq_s", "nasa_tlx"], all))).toEqual([
      "ueq_s",
      "nasa_tlx",
      "custom:a",
      "custom:b",
    ]);
    // The caller's list is left as it came.
    expect(all.map((c) => c.id)).toEqual(["b", "a", "c"]);
  });

  it("is empty without either field, and passes over an unknown key", () => {
    expect(administeredDefs(null, undefined)).toEqual([]);
    expect(administeredDefs(undefined, null)).toEqual([]);
    expect(keys(administeredDefs(["attrakdiff", "toString", "ueq_s"], []))).toEqual(["ueq_s"]);
  });

  it("gives the version in force the keys of its earlier ones", () => {
    const defs = administeredDefs([], versions);
    expect(keys(defs)).toEqual(["custom:v3"]);
    expect(defs[0].earlierKeys).toEqual(["custom:v2", "custom:v1"]);
  });
});

describe("defAnswered", () => {
  const [def] = administeredDefs([], [custom("a")]);

  it("needs every item under its own key", () => {
    expect(defAnswered(def, [])).toBe(false);
    expect(defAnswered(def, [row("custom:a", 1)])).toBe(false);
    expect(defAnswered(def, [row("custom:a", 1), row("custom:b", 2)])).toBe(false);
    expect(defAnswered(def, [row("custom:a", 1), row("custom:a", 2)])).toBe(true);
  });

  it("a session that answered version 1 is not asked version 2", () => {
    const [v2] = administeredDefs([], [custom("v1", { ...ARCHIVED, superseded_by: "v2" }), custom("v2")]);
    expect(defAnswered(v2, [row("custom:v1", 1)])).toBe(true);
    expect(nextDef([v2], [row("custom:v1", 1)], new Set())).toBeUndefined();
  });
});

describe("nextDef", () => {
  const defs = administeredDefs(["ueq_s"], [custom("a")]);
  const ueq = Array.from({ length: 8 }, (_, i) => row("ueq_s", i + 1));

  it("takes the first one still to answer", () => {
    expect(nextDef(defs, [], new Set())?.key).toBe("ueq_s");
  });

  it("skips one that is answered and one already submitted", () => {
    expect(nextDef(defs, ueq, new Set())?.key).toBe("custom:a");
    expect(nextDef(defs, [], new Set(["ueq_s"]))?.key).toBe("custom:a");
    expect(nextDef(defs, ueq, new Set(["custom:a"]))).toBeUndefined();
  });
});

describe("nextDef, when this tab has sent an earlier version", () => {
  it("does not ask the later one, even before the stored answers are read again", () => {
    const [v3] = administeredDefs([], versions);
    expect(nextDef([v3], [], new Set(["custom:v1"]))).toBeUndefined();
    expect(nextDef([v3], [], new Set(["custom:other"]))).toBe(v3);
  });
});

describe("submitFailure", () => {
  const refused = (message: string) => ({ code: "23514", message });

  it.each([
    [{ code: "23505" }, "already-answered"],
    [refused("questionnaire changed"), "changed"],
    [{ message: "questionnaire removed" }, "gone"],
    [refused("questionnaire removed"), "gone"],
    [{ code: "23503" }, "gone"],
    // The rest of what the answer trigger and the table refuse.
    [refused("questionnaire of another template"), "failed"],
    [refused("no such item"), "failed"],
    [refused("score not on the scale"), "failed"],
    [new Error("network"), "failed"],
    [null, "failed"],
    [undefined, "failed"],
    ["questionnaire changed", "failed"],
  ])("%o is %s", (error, expected) => {
    expect(submitFailure(error)).toBe(expected);
  });
});

/** Four statements on 1 to 5, the second and fourth worded the other way round. */
const statements = [1, 2, 3, 4].map((number) => ({
  number,
  text: `Statement ${number}`,
  reversed: number % 2 === 0,
  subscale: number < 3 ? "Finding" : "Trust",
  low_anchor: null,
  high_anchor: null,
}));
const fixtureA = (id: string, over: Partial<CustomInstrument> = {}) =>
  custom(id, { name: "Confidence with the ticket app", items: statements, ...over });

const answers = (instrument: string, scores: number[]) =>
  scores.map((score, i) => ({ instrument, item_number: i + 1, score }));
const held = (...rows: ReturnType<typeof answers>[]) => ({ instrument_answers: rows.flat() });
const summarize = (
  instruments: string[],
  own: CustomInstrument[],
  sessions: ReturnType<typeof held>[],
) =>
  summarizeQuestionnaires(
    scorersFor(instruments, own, sessions.flatMap((s) => s.instrument_answers)),
    sessions,
  );

describe("scorersFor", () => {
  it("lists a standard one that is selected, or that was answered", () => {
    expect(keys(scorersFor(["sus", "ueq_s", "nasa_tlx"], [], []))).toEqual(["nasa_tlx", "ueq_s"]);
    expect(keys(scorersFor(["sus"], [], answers("ueq_s", [4])))).toEqual(["ueq_s"]);
    expect(scorersFor(null, [], [])).toEqual([]);
    expect(scorersFor(undefined, [], [])).toEqual([]);
  });

  it("says how each standard one is scored", () => {
    const [tlx, ueq] = scorersFor(["nasa_tlx", "ueq_s"], [], []);
    expect(tlx).toMatchObject({
      name: "NASA-TLX",
      own: false,
      scoring: "mean",
      range: { low: 0, high: 100 },
      scoreLabel: "Raw TLX, 0 to 100",
    });
    expect(ueq).toMatchObject({
      name: "UEQ-S",
      own: false,
      scoring: "mean",
      range: { low: -3, high: 3 },
      scoreLabel: "average, -3 to +3",
    });
  });

  it("puts a removed one before its earlier versions, and keeps them together", () => {
    const own = [
      fixtureA("first", { ...ARCHIVED, superseded_by: "last" }),
      fixtureA("other", ARCHIVED),
      fixtureA("last", { ...ARCHIVED, created_at: "2026-12-03T00:00:00Z" }),
    ];
    const rows = ["first", "other", "last"].flatMap((id) => answers(`custom:${id}`, [1, 1, 1, 1]));
    expect(keys(scorersFor([], own, rows))).toEqual(["custom:other", "custom:last", "custom:first"]);
  });

  it("lists the active own ones and the answered archived ones, each active one before its earlier versions", () => {
    const own = [
      fixtureA("old", { ...ARCHIVED, superseded_by: "mid" }),
      fixtureA("mid", { ...ARCHIVED, superseded_by: "now" }),
      fixtureA("unanswered", { ...ARCHIVED, superseded_by: "now" }),
      fixtureA("removed", ARCHIVED),
      fixtureA("dropped", ARCHIVED),
      fixtureA("second", { sort_order: 1 }),
      fixtureA("now"),
    ];
    const rows = ["old", "mid", "removed"].flatMap((id) => answers(`custom:${id}`, [1, 1, 1, 1]));
    const scorers = scorersFor([], own, rows);

    expect(keys(scorers)).toEqual([
      "custom:now",
      "custom:mid",
      "custom:old",
      "custom:second",
      "custom:removed",
    ]);
    expect(scorers.map((s) => [s.earlierVersion, s.noLongerAsked])).toEqual([
      [false, false],
      [true, false],
      [true, false],
      [false, false],
      [false, true],
    ]);
    expect(scorers[0]).toMatchObject({
      own: true,
      scoring: "mean",
      range: { low: 1, high: 5 },
      scoreLabel: "average, scale 1 to 5",
    });
  });
});

describe("summarizeQuestionnaires", () => {
  it("averages the sessions that answered, reversed items turned first", () => {
    const [row] = summarize(
      [],
      [fixtureA("a")],
      [
        held(answers("custom:a", [5, 1, 4, 2])),
        held(answers("custom:a", [4, 2, 3, 3])),
        held(answers("custom:a", [4, 2, 4, 2])),
      ],
    );
    expect(row.n).toBe(3);
    expect(row.mean).toBe(4);
    // 4.5, 3.5 and 4: sd 0.5, t 4.303 for two degrees of freedom, cut at the top of the scale.
    expect(row.ci!.low).toBeCloseTo(4 - (4.303 * 0.5) / Math.sqrt(3), 9);
    expect(row.ci!.high).toBe(5);
    expect(row.subscales.map((s) => s.name)).toEqual(["Finding", "Trust"]);
    expect(row.subscales[0].mean).toBeCloseTo(13 / 3, 9);
    expect(row.subscales[1].mean).toBeCloseTo(11 / 3, 9);
  });

  it("two versions of one questionnaire are two rows", () => {
    const own = [fixtureA("v1", { ...ARCHIVED, superseded_by: "v2" }), fixtureA("v2")];
    const rows = summarize(
      [],
      own,
      [held(answers("custom:v1", [1, 5, 1, 5])), held(answers("custom:v2", [5, 1, 5, 1]))],
    );
    expect(rows.map((r) => [r.key, r.n, r.mean])).toEqual([
      ["custom:v2", 1, 5],
      ["custom:v1", 1, 1],
    ]);
  });

  it("a session that answered two versions counts once in each row", () => {
    const own = [fixtureA("v1", { ...ARCHIVED, superseded_by: "v2" }), fixtureA("v2")];
    const rows = summarize(
      [],
      own,
      [held(answers("custom:v1", [1, 5, 1, 5]), answers("custom:v2", [5, 1, 5, 1]))],
    );
    expect(rows.map((r) => [r.key, r.n, r.mean])).toEqual([
      ["custom:v2", 1, 5],
      ["custom:v1", 1, 1],
    ]);
  });

  it("a session that answered nothing is not counted", () => {
    const [row] = summarizeQuestionnaires(scorersFor([], [fixtureA("a")], []), [
      held(answers("custom:a", [5, 1, 5, 1])),
      held(),
      { instrument_answers: null },
      {},
    ]);
    expect(row.n).toBe(1);
    expect(row.mean).toBe(5);
    expect(row.ci).toBeNull();
  });

  it("one nobody answered says so", () => {
    const [row] = summarize([], [fixtureA("a")], [held()]);
    expect(row).toMatchObject({ n: 0, mean: null, ci: null, subscales: [] });
  });

  it("says the language and the day of an own one, and neither of a standard one", () => {
    const rows = summarize(
      ["nasa_tlx"],
      [fixtureA("a", { language: "pt" })],
      [held(answers("custom:a", [5, 1, 5, 1]))],
    );
    expect(rows.map((r) => [r.key, r.language, r.writtenAt])).toEqual([
      ["nasa_tlx", undefined, undefined],
      ["custom:a", "pt", "2026-12-01T00:00:00Z"],
    ]);
  });

  it("gives the subscales of an own one their range", () => {
    const [row] = summarize(
      [],
      [fixtureA("a", { scoring: "sum" })],
      [held(answers("custom:a", [5, 1, 4, 2]))],
    );
    expect(row.subscales).toEqual([
      { name: "Finding", mean: 10, range: { low: 2, high: 10 } },
      { name: "Trust", mean: 8, range: { low: 2, high: 10 } },
    ]);
  });

  it("leaves out a standard one the template does not ask and no session answered in full", () => {
    const half = [held(answers("nasa_tlx", [10, 10, 10])), held(answers("ueq_s", [4, 4, 4, 4]))];
    expect(summarize([], [], half)).toEqual([]);
    // Two halves from two sessions are not one set.
    expect(summarize([], [], [held(answers("ueq_s", [4, 4, 4, 4])), held()])).toEqual([]);
    expect(summarize(["ueq_s"], [], half).map((r) => [r.key, r.n])).toEqual([["ueq_s", 0]]);
    const full = [held(answers("ueq_s", [4, 4, 4, 4, 4, 4, 4, 4]))];
    expect(summarize([], [], full).map((r) => [r.key, r.n])).toEqual([["ueq_s", 1]]);
  });

  it("gives NASA-TLX its six scales and UEQ-S its two qualities", () => {
    const [tlx, ueq] = summarize(
      ["nasa_tlx", "ueq_s"],
      [],
      [held(answers("nasa_tlx", [60, 10, 20, 30, 40, 50]), answers("ueq_s", [7, 7, 7, 7, 1, 1, 1, 1]))],
    );
    expect(tlx.mean).toBe(35);
    expect(tlx.subscales[0]).toEqual({ name: "Mental demand", mean: 60 });
    expect(tlx.subscales).toHaveLength(6);
    expect(ueq.mean).toBe(0);
    expect(ueq.subscales).toEqual([
      { name: "Pragmatic quality", mean: 3 },
      { name: "Hedonic quality", mean: -3 },
    ]);
  });
});

describe("customDefinitionsOf", () => {
  it("keeps an archived version that only a session carries, and each id once", () => {
    // A template page's own copy has only the active ones; each session carries all.
    const now = custom("new");
    const old = custom("old", { archived_at: "2026-02-01T00:00:00Z", superseded_by: "new" });
    const sessions = [{ templates: { custom_instruments: [now, old] } }, { templates: { custom_instruments: [now, old] } }];
    expect(customDefinitionsOf({ custom_instruments: [now] }, sessions).map((c) => c.id)).toEqual(["new", "old"]);
  });

  it("keeps the copy with the higher revision, whichever comes first", () => {
    const read = custom("a", { revision: 1, name: "Before" });
    const later = custom("a", { revision: 2, name: "After" });
    const names = (first: CustomInstrument, second: CustomInstrument) =>
      customDefinitionsOf({ custom_instruments: [first] }, [{ templates: { custom_instruments: [second] } }]).map((c) => c.name);
    expect(names(read, later)).toEqual(["After"]);
    expect(names(later, read)).toEqual(["After"]);
  });

  it("of equal revisions keeps the archived copy, which is the later state", () => {
    const active = custom("a");
    const archived = custom("a", { archived_at: "2026-02-01T00:00:00Z", superseded_by: "b" });
    for (const [first, second] of [[active, archived], [archived, active]]) {
      const [kept] = customDefinitionsOf({ custom_instruments: [first] }, [{ templates: { custom_instruments: [second] } }]);
      expect(kept.superseded_by).toBe("b");
    }
  });

  it("takes a template and sessions read without the field", () => {
    expect(customDefinitionsOf({}, [{}, { templates: null }, { templates: {} }])).toEqual([]);
    expect(customDefinitionsOf(null, [])).toEqual([]);
  });
});
