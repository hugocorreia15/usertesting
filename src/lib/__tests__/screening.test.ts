import { describe, expect, it } from "vitest";
import {
  ScreeningRefusedError,
  acceptedAnswerRows,
  capFromText,
  limitError,
  fieldsAfterScreening,
  isSharedLink,
  joinStep,
  joinedPerAnswer,
  mergeScreeningValues,
  parseLimit,
  parseScreeningOutcome,
  screeningCandidates,
  screeningProblems,
  takesPlaceFirst,
  totalError,
  type RefusalOutcome,
  type ScreeningDraft,
} from "../screening";
import type { SessionInvitation, TemplateParticipantField } from "@/types/database";

const field = (
  id: string,
  field_type: TemplateParticipantField["field_type"],
  options: string[] | null,
  sort_order: number,
  label = id,
): TemplateParticipantField => ({
  id,
  template_id: "t1",
  label,
  field_type,
  options,
  sort_order,
  rating_min: null,
  rating_max: null,
  created_at: "2026-01-01T00:00:00Z",
});

const BUS = "How often they take the bus";
const fields = [
  field("tf1", "select", ["Every day", "Every week", "Hardly ever"], 0, BUS),
  field("tf2", "select", ["Android"], 1, "Phone"),
  field("tf3", "text", null, 2),
  field("tf4", "multiple_choice", ["Bus", "Metro"], 3),
];
const LIMIT_ERROR = "A limit must be a whole number of 1 or more.";

describe("parseScreeningOutcome", () => {
  it("accepts the five outcomes", () => {
    for (const o of ["admitted", "not_eligible", "group_full", "link_full", "closed"])
      expect(parseScreeningOutcome(o)).toBe(o);
  });

  it("throws on anything else", () => {
    for (const bad of [null, undefined, "", "ADMITTED", 1, { outcome: "admitted" }])
      expect(() => parseScreeningOutcome(bad)).toThrow();
  });

  it("has an error that carries the refusal", () => {
    const error = new ScreeningRefusedError("group_full");
    expect(error).toBeInstanceOf(ScreeningRefusedError);
    expect(error).toBeInstanceOf(Error);
    expect(error.outcome).toBe("group_full");
  });
});

describe("screeningCandidates", () => {
  it("keeps Single Choice fields with two or more options", () => {
    expect(screeningCandidates(fields).map((f) => f.id)).toEqual(["tf1"]);
  });

  it("orders them by sort_order without reordering the input", () => {
    const input = [field("b", "select", ["1", "2"], 2), field("a", "select", ["1", "2"], 1)];
    expect(screeningCandidates(input).map((f) => f.id)).toEqual(["a", "b"]);
    expect(input.map((f) => f.id)).toEqual(["b", "a"]);
  });

  it("does not count a repeated or empty option as a second answer", () => {
    const input = [
      field("repeat", "select", ["Android", "Android"], 0),
      field("empty", "select", ["Android", ""], 1),
      field("none", "select", null, 2),
    ];
    expect(screeningCandidates(input)).toEqual([]);
  });
});

describe("screeningProblems", () => {
  it("wants at least one accepted answer per question", () => {
    expect(screeningProblems([{ fieldId: "tf1", accepted: {} }], fields).errors)
      .toEqual([`Accept at least one answer to “${BUS}”, or stop asking it.`]);
  });

  it("does not count an answer the field no longer offers", () => {
    expect(screeningProblems([{ fieldId: "tf1", accepted: { Never: null } }], fields).errors)
      .toEqual([`Accept at least one answer to “${BUS}”, or stop asking it.`]);
  });

  it("names an accepted answer the field no longer offers beside one it does", () => {
    const accepted = { "Every day": null, Never: 3, Rarely: null };
    expect(screeningProblems([{ fieldId: "tf1", accepted }], fields).errors).toEqual([
      `“Never” is no longer an answer to “${BUS}”.`,
      `“Rarely” is no longer an answer to “${BUS}”.`,
    ]);
  });

  it("wants limits to be whole numbers the database can hold", () => {
    for (const cap of [0, -1, 2.5, NaN])
      expect(screeningProblems([{ fieldId: "tf1", accepted: { "Every day": cap } }], fields).errors)
        .toEqual([LIMIT_ERROR]);
    expect(screeningProblems([{ fieldId: "tf1", accepted: { "Every day": 2147483647 } }], fields).errors)
      .toEqual([]);
  });

  it("says when a limit is too large", () => {
    for (const cap of [2147483648, 1e21, Infinity])
      expect(screeningProblems([{ fieldId: "tf1", accepted: { "Every day": cap } }], fields).errors)
        .toEqual(["That limit is too large."]);
  });

  it("says the limit message once however many limits are wrong", () => {
    const draft = [{ fieldId: "tf1", accepted: { "Every day": 0, "Every week": -1 } }];
    expect(screeningProblems(draft, fields).errors).toEqual([LIMIT_ERROR]);
  });

  it("notes a question that turns nobody away", () => {
    const accepted = { "Every day": null, "Every week": null, "Hardly ever": null };
    expect(screeningProblems([{ fieldId: "tf1", accepted }], fields)).toEqual({
      errors: [],
      notes: [`Every answer to “${BUS}” is accepted with no limit, so it only records the answer.`],
    });
    expect(
      screeningProblems([{ fieldId: "tf1", accepted: { ...accepted, "Every day": 3 } }], fields).notes,
    ).toEqual([]);
  });

  it("has nothing to note when an answer is left out", () => {
    expect(screeningProblems([{ fieldId: "tf1", accepted: { "Every day": null } }], fields))
      .toEqual({ errors: [], notes: [] });
  });

  it("looks only at the distinct, non-empty options", () => {
    const messy = [field("tf1", "select", ["Yes", "Yes", "", "No"], 0, "Rides")];
    expect(screeningProblems([{ fieldId: "tf1", accepted: { Yes: null, No: null } }], messy)).toEqual({
      errors: [],
      notes: ["Every answer to “Rides” is accepted with no limit, so it only records the answer."],
    });
    expect(screeningProblems([{ fieldId: "tf1", accepted: { "": null } }], messy).errors)
      .toEqual(["Accept at least one answer to “Rides”, or stop asking it."]);
  });

  it("counts a question that is in the draft twice only once", () => {
    const question = { fieldId: "tf1", accepted: { "Every day": null, "Every week": null, "Hardly ever": null } };
    expect(screeningProblems([question, question], fields).notes).toHaveLength(1);
    expect(screeningProblems([question, { fieldId: "tf1", accepted: {} }], fields).errors).toEqual([]);
  });

  it("reports every faulty question, in the order of the draft", () => {
    const draft: ScreeningDraft = [
      { fieldId: "gone", accepted: {} },
      { fieldId: "tf1", accepted: {} },
    ];
    expect(screeningProblems(draft, fields).errors).toEqual([
      "A question you chose is no longer in this template. Stop asking it.",
      `Accept at least one answer to “${BUS}”, or stop asking it.`,
    ]);
  });

  it("refuses a field the template no longer has", () => {
    expect(screeningProblems([{ fieldId: "gone", accepted: { Yes: null } }], fields).errors)
      .toEqual(["A question you chose is no longer in this template. Stop asking it."]);
  });

  it("refuses a field that can no longer be asked", () => {
    expect(screeningProblems([{ fieldId: "tf2", accepted: { Android: null } }], fields).errors)
      .toEqual(["“Phone” is no longer a Single Choice question with at least two answers. Stop asking it."]);
  });
});

describe("acceptedAnswerRows", () => {
  const row = (answer: string, cap: number | null) => ({
    invitation_id: "inv1",
    field_id: "tf1",
    answer,
    cap,
  });

  it("lists the accepted answers in the field's option order", () => {
    const draft = [{ fieldId: "tf1", accepted: { "Hardly ever": 3, "Every day": null } }];
    expect(acceptedAnswerRows(draft, fields, "inv1")).toEqual([
      row("Every day", null),
      row("Hardly ever", 3),
    ]);
  });

  it("writes a repeated option once and an empty one never", () => {
    const messy = [field("tf1", "select", ["Yes", "Yes", "", "No"], 0)];
    const draft = [{ fieldId: "tf1", accepted: { Yes: 2, "": null, No: null } }];
    expect(acceptedAnswerRows(draft, messy, "inv1")).toEqual([row("Yes", 2), row("No", null)]);
  });

  it("keeps the option exactly as written", () => {
    const spaced = [field("tf1", "select", [" Yes ", "No"], 0)];
    expect(acceptedAnswerRows([{ fieldId: "tf1", accepted: { " Yes ": null } }], spaced, "inv1"))
      .toEqual([row(" Yes ", null)]);
  });

  it("does not take an inherited name for an accepted answer", () => {
    const odd = [field("tf1", "select", ["constructor", "toString"], 0)];
    expect(acceptedAnswerRows([{ fieldId: "tf1", accepted: {} }], odd, "inv1")).toEqual([]);
  });

  it("writes one set of rows for a field that is in the draft twice", () => {
    const draft: ScreeningDraft = [
      { fieldId: "tf1", accepted: { "Every day": 2 } },
      { fieldId: "tf1", accepted: { "Every day": 5, "Every week": null } },
    ];
    expect(acceptedAnswerRows(draft, fields, "inv1")).toEqual([row("Every day", 2)]);
  });

  it("writes nothing for a field that is gone or no longer Single Choice", () => {
    const draft: ScreeningDraft = [
      { fieldId: "gone", accepted: { Yes: null } },
      { fieldId: "tf4", accepted: { Bus: null } },
    ];
    expect(acceptedAnswerRows(draft, fields, "inv1")).toEqual([]);
  });
});

describe("parseLimit", () => {
  it("reads a blank as no limit and trims a number", () => {
    expect(parseLimit("")).toBeNull();
    expect(parseLimit("   ")).toBeNull();
    expect(parseLimit(" 3 ")).toBe(3);
    expect(parseLimit("2147483647")).toBe(2147483647);
  });

  it("rejects anything that is not a whole number the database can hold", () => {
    for (const bad of ["0", "-1", "2.5", "abc", "1e3", "3.0", "+3", "0x10", "2147483648", "9".repeat(400)])
      expect(parseLimit(bad)).toBe("invalid");
  });
});

describe("values of an admitted person", () => {
  it("does not ask the screening questions again", () => {
    expect(fieldsAfterScreening([{ id: "tf1" }, { id: "tf2" }, { id: "tf3" }], ["tf1"]).map((f) => f.id))
      .toEqual(["tf2", "tf3"]);
  });

  it("saves the screening answer over any other value of that field", () => {
    expect(
      mergeScreeningValues(
        [{ field_id: "tf2", value: "Android" }, { field_id: "tf1", value: "Every week" }],
        { tf1: "Every day" },
        ["tf1"],
      ),
    ).toEqual([{ field_id: "tf2", value: "Android" }, { field_id: "tf1", value: "Every day" }]);
  });

  it("gives a repeated question one value", () => {
    expect(mergeScreeningValues([], { tf1: "Every day" }, ["tf1", "tf1"]))
      .toEqual([{ field_id: "tf1", value: "Every day" }]);
  });

  it("ignores an answer to a question the link does not ask", () => {
    expect(mergeScreeningValues([], { tf1: "Every day", tf2: "Android" }, ["tf1"]))
      .toEqual([{ field_id: "tf1", value: "Every day" }]);
  });

  it("drops a typed value of a screened field that has no screening answer", () => {
    expect(
      mergeScreeningValues(
        [{ field_id: "tf1", value: "Every week" }, { field_id: "tf2", value: "Android" }],
        {},
        ["tf1"],
      ),
    ).toEqual([{ field_id: "tf2", value: "Android" }]);
  });

  it("adds nothing for a question without an answer", () => {
    expect(mergeScreeningValues([], {}, ["tf1"])).toEqual([]);
  });
});

it("counts who joined with each accepted answer", () => {
  expect(joinedPerAnswer([{ answer_id: "a", joined: 2 }, { answer_id: "b", joined: 0 }]))
    .toEqual(new Map([["a", 2], ["b", 0]]));
});

describe("joinStep", () => {
  type Input = Parameters<typeof joinStep>[0];
  const inv: Input["invitation"] = { screening_field_ids: ["tf1"], max_responses: 12, response_count: 3 };
  const bus: Input["templateFields"][number] = {
    id: "tf1",
    field_type: "select",
    options: ["Every day", "Hardly ever"],
  };
  const step = (
    i: Input["invitation"],
    f: Input["templateFields"] = [bus],
    admitted = false,
    refusal: RefusalOutcome | null = null,
    holdsPlace = false,
  ) => joinStep({ invitation: i, templateFields: f, admitted, refusal, holdsPlace });

  it("goes to the questions, then the details", () => {
    expect(step({ ...inv, screening_field_ids: [], max_responses: null }, [])).toEqual({ kind: "details" });
    expect(step(inv)).toEqual({ kind: "screening" });
    expect(step(inv, [bus], true)).toEqual({ kind: "details" });
    expect(step({ max_responses: null, response_count: 0 }, [])).toEqual({ kind: "details" });
  });

  it("says full only where the place is taken first", () => {
    expect(step({ ...inv, response_count: 12 })).toEqual({ kind: "full" });
    expect(step({ ...inv, screening_field_ids: [], response_count: 12 }, [])).toEqual({ kind: "full" });
    expect(step({ ...inv, screening_field_ids: [] }, [])).toEqual({ kind: "details" });
    expect(step({ ...inv, max_responses: null, response_count: 99 })).toEqual({ kind: "screening" });
    expect(step({ screening_field_ids: [], max_responses: 1, response_count: 1 }, [])).toEqual({ kind: "details" });
  });

  it("is unavailable when a question cannot be asked", () => {
    expect(step(inv, [{ ...bus, id: "tf2" }])).toEqual({ kind: "unavailable" });
    expect(step(inv, [{ ...bus, field_type: "text" }])).toEqual({ kind: "unavailable" });
    expect(step({ ...inv, response_count: 12 }, [])).toEqual({ kind: "unavailable" });
  });

  it("is unavailable when a question has nothing to pick", () => {
    for (const options of [null, [], [""]])
      expect(step(inv, [{ ...bus, options }])).toEqual({ kind: "unavailable" });
  });

  it("still asks a question with one answer, which the database admits on", () => {
    expect(step(inv, [{ ...bus, options: ["", "Every day"] }])).toEqual({ kind: "screening" });
  });

  it("never tells somebody who holds a place that the link is full", () => {
    const full = { ...inv, response_count: 12 };
    expect(step(full, [bus], true)).toEqual({ kind: "full" });
    expect(step(full, [bus], true, null, true)).toEqual({ kind: "details" });
    expect(step({ ...full, screening_field_ids: [] }, [], false, null, true)).toEqual({ kind: "details" });
  });

  it("keeps a refusal and a missing question ahead of a held place", () => {
    expect(step(inv, [bus], true, "closed", true)).toEqual({ kind: "refused", outcome: "closed" });
    expect(step(inv, [], true, null, true)).toEqual({ kind: "unavailable" });
  });

  it("fills a screened link for one person", () => {
    const one = { ...inv, max_responses: 1, response_count: 0 };
    expect(step(one)).toEqual({ kind: "screening" });
    expect(step({ ...one, response_count: 1 })).toEqual({ kind: "full" });
  });

  it("puts a refusal before everything else", () => {
    expect(step(inv, [bus], true, "group_full")).toEqual({ kind: "refused", outcome: "group_full" });
    expect(step({ ...inv, response_count: 12 }, [], false, "closed"))
      .toEqual({ kind: "refused", outcome: "closed" });
  });
});

describe("kinds of link", () => {
  const link = (
    max_responses: number | null,
    screening_field_ids?: string[],
  ): Pick<SessionInvitation, "max_responses" | "screening_field_ids"> => ({
    max_responses,
    screening_field_ids,
  });

  it("tells shared links from personal ones", () => {
    expect(isSharedLink(link(1, []))).toBe(false);
    expect(isSharedLink(link(1))).toBe(false);
    expect(isSharedLink(link(null, []))).toBe(true);
    expect(isSharedLink(link(1, ["tf1"]))).toBe(true);
    expect(isSharedLink(link(12, []))).toBe(true);
  });

  it("takes the place first only when screened or capped above one", () => {
    expect(takesPlaceFirst(link(null, []))).toBe(false);
    expect(takesPlaceFirst(link(null))).toBe(false);
    expect(takesPlaceFirst(link(1, []))).toBe(false);
    expect(takesPlaceFirst(link(12, []))).toBe(true);
    expect(takesPlaceFirst(link(null, ["tf1"]))).toBe(true);
    expect(takesPlaceFirst(link(1, ["tf1"]))).toBe(true);
  });
});

describe("capFromText", () => {
  it.each([
    ["", null],
    ["  ", null],
    ["1", 1],
    [" 12 ", 12],
    ["2147483647", 2147483647],
  ])("reads %j as %s", (text, cap) => {
    expect(capFromText(text)).toBe(cap);
  });

  it.each(["0", "000", "-2", "1.5", "3.0", "1e3", "0x10", "abc"])(
    "keeps %j as a limit that is none",
    (text) => {
      expect(capFromText(text)).toBe(0);
    },
  );

  it.each(["2147483648", "3000000000", "9".repeat(400)])("keeps %s as too large", (text) => {
    expect(capFromText(text)).toBe(2147483648);
  });
});

describe("limitError", () => {
  it.each([null, 1, 12, 2147483647])("has nothing against %s", (cap) => {
    expect(limitError(cap)).toBeNull();
  });

  it.each([0, -1, 2.5, NaN])("wants a whole number instead of %s", (cap) => {
    expect(limitError(cap)).toBe(LIMIT_ERROR);
  });

  it("says when a limit is too large", () => {
    expect(limitError(2147483648)).toBe("That limit is too large.");
  });
});

describe("totalError", () => {
  it("sends one person to a personal link, though one is a limit for an answer", () => {
    expect(totalError(1)).toBe("For one person, use a personal link.");
    expect(limitError(1)).toBeNull();
  });

  it("otherwise says what limitError says", () => {
    expect(totalError(null)).toBeNull();
    expect(totalError(2)).toBeNull();
    expect(totalError(0)).toBe(LIMIT_ERROR);
  });
});
