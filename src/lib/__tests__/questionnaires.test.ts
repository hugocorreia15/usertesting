import { describe, expect, it } from "vitest";
import { administeredDefs, defAnswered, nextDef, submitFailure } from "../questionnaires";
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
