import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { fakeTables, type FakeTables, type Row } from "./helpers/fake-tables";

/**
 * A field's id is what a tablet stores an answer under. If a save gives the
 * same field a new id, an answer from a tablet that joined before it has
 * nowhere to go, so a save must never do that without need.
 */
const holder = vi.hoisted(() => ({ fake: null as unknown as FakeTables }));
vi.mock("@/lib/supabase", () => ({
  supabase: new Proxy({}, { get: (_t, key: string) => (holder.fake.client as Record<string, unknown>)[key] }),
}));

import { normalizeDefinition } from "@/lib/custom-instruments";
import type { CustomInstrumentDefinition } from "@/types/database";
import { duplicateFailure, useCreateTemplate, useDuplicateTemplate, useUpdateTemplate } from "../use-templates";

const TEMPLATE = "10000000-0000-4000-8000-000000000001";
const TASK = "20000000-0000-4000-8000-000000000001";
const uuid = (n: number) => `30000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

beforeEach(() => {
  holder.fake = fakeTables();
  holder.fake.tables = {
    templates: [{ id: TEMPLATE, name: "Meters" }],
    template_tasks: [{ id: TASK, template_id: TEMPLATE, name: "Read the meters" }],
  };
});
afterEach(cleanup);

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { mutations: { retry: false } } })}>
    {children}
  </QueryClientProvider>
);

const item = (number: number, text: string, reversed: boolean, subscale: string) => ({
  number, text, reversed, subscale, low_anchor: null, high_anchor: null,
});

/** A questionnaire as the database holds it, under this name. */
const questionnaire = (name: string): CustomInstrumentDefinition =>
  normalizeDefinition({
    name,
    instructions: "Choose the answer that best matches your experience for each statement.",
    source: null,
    language: "en",
    scale_min: 1,
    scale_max: 5,
    low_anchor: "Strongly disagree",
    high_anchor: "Strongly agree",
    scoring: "mean",
    items: [
      item(1, "I could find the ticket I needed.", false, "Finding"),
      item(2, "Getting to the right ticket took too many steps.", true, "Finding"),
      item(3, "I knew how much I would pay before paying.", false, "Trust"),
      item(4, "I was unsure whether my ticket was valid.", true, "Trust"),
    ],
  });

/** The four tables whose rows participants answer, each as the form sends them. */
const KINDS = [
  {
    table: "task_questions",
    row: (id: string | undefined, text: string, i = 0) => ({
      id, question_text: text, question_type: "number", answer_timing: "during",
      options: null, rating_min: null, rating_max: null, sort_order: i,
    }),
    stored: { task_id: TASK, question_type: "number", answer_timing: "during", options: null },
    text: "question_text",
    input: (rows: unknown[]) => ({ tasks: [{ id: TASK, name: "Read the meters", sort_order: 0, task_questions: rows }] }),
  },
  {
    table: "template_error_types",
    row: (id: string | undefined, text: string) => ({ id, code: "E", label: text }),
    stored: { template_id: TEMPLATE, code: "E" },
    text: "label",
    input: (rows: unknown[]) => ({ error_types: rows }),
  },
  {
    table: "template_questions",
    row: (id: string | undefined, text: string, i = 0) => ({ id, question_text: text, sort_order: i }),
    stored: { template_id: TEMPLATE },
    text: "question_text",
    input: (rows: unknown[]) => ({ questions: rows }),
  },
  {
    table: "custom_instruments",
    row: (id: string | undefined, text: string, i = 0) => ({ id, sort_order: i, ...questionnaire(text) }),
    stored: { template_id: TEMPLATE, ...questionnaire("Meter 1") },
    text: "name",
    input: (rows: unknown[]) => ({ custom_instruments: rows }),
  },
] as const;

const keepTask = [{ id: TASK, name: "Read the meters", sort_order: 0, task_questions: [] }];

async function save(input: object) {
  const { result } = renderHook(() => useUpdateTemplate(), { wrapper });
  return result.current.mutateAsync({
    id: TEMPLATE, name: "Meters", groups: [], tasks: keepTask,
    error_types: [], questions: [], participant_fields: [], ...input,
  } as never);
}

const rowsIn = (table: string) => holder.fake.tables[table] ?? [];
const active = (table: string) => rowsIn(table).filter((r) => !r.archived_at);
const put = (table: string, ...rows: Row[]) =>
  (holder.fake.tables[table] = rows.map((r) => ({ archived_at: null, superseded_by: null, ...r })));

describe.each(KINDS)("saving $table", ({ table, row, stored, text, input }) => {
  it("keeps the id of a new row when the same open form is saved twice", async () => {
    const form = input([row(uuid(1), "Meter 1"), row(uuid(2), "Meter 2", 1)]);
    await save(form);
    expect(active(table).map((r) => r.id)).toEqual([uuid(1), uuid(2)]);
    holder.fake.log.length = 0;
    await save(form);
    expect(active(table).map((r) => r.id)).toEqual([uuid(1), uuid(2)]);
    expect(holder.fake.log).not.toContain(`insert ${table}`);
    expect(holder.fake.log).not.toContain(`delete ${table}`);
  });

  it("still saves again after an answered row was reworded", async () => {
    put(table, { id: uuid(1), ...stored, [text]: "Meter 1" });
    holder.fake.counts.set(uuid(1), 3);
    const form = input([row(uuid(1), "First meter")]);
    await save(form);
    await save(form);
    // The answered row keeps its wording, and the new wording is there once.
    expect(rowsIn(table).find((r) => r.id === uuid(1))).toMatchObject({ [text]: "Meter 1" });
    expect(rowsIn(table).find((r) => r.id === uuid(1))?.archived_at).toBeTruthy();
    expect(active(table)).toHaveLength(1);
    expect(active(table)[0]).toMatchObject({ [text]: "First meter" });
    expect(active(table)[0].id).not.toBe(uuid(1));
  });

  it("gives a new id only to the row whose id is taken by an archived one", async () => {
    put(table, { id: uuid(1), ...stored, [text]: "Meter 1", archived_at: "2026-01-01T00:00:00Z" });
    await save(input([row(uuid(1), "Meter 1"), row(uuid(2), "Meter 2", 1)]));
    const [first, second] = active(table);
    expect(first.id).toMatch(UUID);
    expect(first.id).not.toBe(uuid(1));
    expect(second.id).toBe(uuid(2));
  });

  it("saves a batch where some rows have no id, or one that is no uuid", async () => {
    await save(input([row(uuid(1), "Meter 1"), row(undefined, "Meter 2", 1), row("new-3", "Meter 3", 2)]));
    const ids = active(table).map((r) => r.id as string);
    expect(ids).toHaveLength(3);
    expect(ids[0]).toBe(uuid(1));
    expect(ids[1]).toMatch(UUID);
    expect(ids[2]).toMatch(UUID);
    expect(new Set(ids).size).toBe(3);
  });

  it("stops when what is stored cannot be read, and inserts nothing again", async () => {
    put(table, { id: uuid(1), ...stored, [text]: "Meter 1" });
    holder.fake.failReads.add(table);
    await expect(save(input([row(uuid(1), "Meter 1")]))).rejects.toMatchObject({
      message: `could not read ${table}`,
    });
    expect(rowsIn(table)).toHaveLength(1);
    expect(holder.fake.log).not.toContain(`insert ${table}`);
  });
});

describe("saving questionnaires", () => {
  const TABLE = "custom_instruments";
  const OLD = "2026-01-01T00:00:00Z";
  const stored = (id: string, name: string, more: Row = {}): Row => ({
    id, template_id: TEMPLATE, sort_order: 0, revision: 1, ...questionnaire(name), ...more,
  });
  const form = (id: string | undefined, name: string, sort_order = 0) => ({ id, sort_order, ...questionnaire(name) });
  const byId = (id: unknown) => rowsIn(TABLE).find((r) => r.id === id);
  const sentTo = (call: string) => holder.fake.sent.filter((s) => s.call === `${call} ${TABLE}`).flatMap((s) => s.values);

  it("a second change from the same open form keeps one line of versions", async () => {
    put(TABLE, stored(uuid(1), "Confidence"));
    holder.fake.counts.set(uuid(1), 3);
    await save({ custom_instruments: [form(uuid(1), "Confidence, second")] });
    const v2 = byId(uuid(1))?.superseded_by;
    expect(byId(v2)).toMatchObject({ name: "Confidence, second", archived_at: null });

    await save({ custom_instruments: [form(uuid(1), "Confidence, third")] });
    expect(rowsIn(TABLE)).toHaveLength(2);
    expect(active(TABLE)).toHaveLength(1);
    expect(active(TABLE)[0]).toMatchObject({ id: v2, name: "Confidence, third" });
    expect(byId(uuid(1))).toMatchObject({ name: "Confidence", superseded_by: v2 });
    expect(holder.fake.log).not.toContain(`delete ${TABLE}`);
  });

  it("adds a third version when the second was answered between two saves of one form", async () => {
    put(TABLE, stored(uuid(1), "Confidence"));
    holder.fake.counts.set(uuid(1), 3);
    await save({ custom_instruments: [form(uuid(1), "Confidence, second")] });
    const v2 = byId(uuid(1))?.superseded_by as string;
    holder.fake.counts.set(v2, 1);

    await save({ custom_instruments: [form(uuid(1), "Confidence, third")] });
    expect(rowsIn(TABLE)).toHaveLength(3);
    expect(byId(uuid(1))).toMatchObject({ name: "Confidence", superseded_by: v2 });
    const v3 = byId(v2)?.superseded_by;
    expect(byId(v2)).toMatchObject({ name: "Confidence, second", archived_at: expect.any(String) });
    expect(active(TABLE)).toEqual([expect.objectContaining({ id: v3, name: "Confidence, third" })]);
    expect(holder.fake.log).not.toContain(`delete ${TABLE}`);
  });

  it("a save that does not mention questionnaires leaves them alone", async () => {
    put(TABLE, stored(uuid(1), "Confidence"));
    await save({});
    expect(rowsIn(TABLE)).toHaveLength(1);
    expect(holder.fake.log.filter((l) => l.endsWith(TABLE))).toEqual([]);
  });

  it("an empty list removes them: answered ones are archived, the others deleted", async () => {
    put(TABLE, stored(uuid(1), "Answered"), stored(uuid(2), "Draft"));
    holder.fake.counts.set(uuid(1), 3);
    await save({ custom_instruments: [] });
    expect(rowsIn(TABLE)).toEqual([expect.objectContaining({ id: uuid(1), archived_at: expect.any(String) })]);
  });

  it("an answered questionnaire that only moved keeps its id", async () => {
    put(TABLE, stored(uuid(1), "Confidence"));
    holder.fake.counts.set(uuid(1), 3);
    await save({ custom_instruments: [form(uuid(1), "Confidence", 1)] });
    expect(rowsIn(TABLE)).toEqual([
      expect.objectContaining({ id: uuid(1), sort_order: 1, archived_at: null, name: "Confidence" }),
    ]);
  });

  // The database refuses any change to the wording of an answered row, spaces
  // included, so the trimmed form of the same wording must not be sent.
  it("does not send the wording of an answered questionnaire that was stored untrimmed", async () => {
    const untrimmed = { name: " Confidence ", low_anchor: "Strongly disagree " };
    put(TABLE, stored(uuid(1), "Confidence", untrimmed));
    holder.fake.counts.set(uuid(1), 3);
    await save({ custom_instruments: [{ ...form(uuid(1), "Confidence", 1), ...untrimmed }] });
    expect(sentTo("update")).toEqual([{ sort_order: 1, template_id: TEMPLATE }]);
    expect(rowsIn(TABLE)).toEqual([expect.objectContaining({ id: uuid(1), sort_order: 1, archived_at: null, ...untrimmed })]);
  });

  it("saves changed wording trimmed", async () => {
    put(TABLE, stored(uuid(1), "Confidence"));
    await save({ custom_instruments: [{ ...form(uuid(1), "  Trust "), source: "  " }] });
    expect(byId(uuid(1))).toMatchObject({ name: "Trust", source: null });
  });

  it("saves a row left with an archived id as a new questionnaire", async () => {
    const v1 = stored(uuid(1), "Confidence", { archived_at: OLD, superseded_by: uuid(2) });
    const removed = stored(uuid(3), "Trust", { archived_at: OLD });
    put(TABLE, v1, stored(uuid(2), "Confidence, second"), removed);
    const before = structuredClone([byId(uuid(1)), byId(uuid(3))]) as Row[];
    await save({
      custom_instruments: [
        form(uuid(2), "Confidence, second"), form(uuid(1), "Confidence, again", 1), form(uuid(3), "Trust, again", 2),
      ],
    });
    expect(active(TABLE).map((r) => r.name)).toEqual(["Confidence, second", "Confidence, again", "Trust, again"]);
    const [kept, ...added] = active(TABLE).map((r) => r.id as string);
    // Only the one without a successor changes: it now has one.
    expect(byId(uuid(1))).toEqual(before[0]);
    expect(byId(uuid(3))).toEqual({ ...before[1], superseded_by: added[1] });
    expect(kept).toBe(uuid(2));
    for (const id of added) {
      expect(id).toMatch(UUID);
      expect([uuid(1), uuid(3)]).not.toContain(id);
    }
  });

  it("removing one that has just been answered asks for a second save", async () => {
    put(TABLE, stored(uuid(1), "Confidence"));
    holder.fake.refuse.set(`delete ${TABLE}`, { code: "23503", message: "violates foreign key constraint" });
    await expect(save({ custom_instruments: [] })).rejects.toThrow(
      "Somebody has just answered a questionnaire you removed. Save again to archive it.",
    );
    // The second save knows about the answer.
    holder.fake.counts.set(uuid(1), 1);
    await save({ custom_instruments: [] });
    expect(byId(uuid(1))?.archived_at).toBeTruthy();
  });

  const RELOAD = 'Somebody else changed "Confidence" while you had it open. Reload the page to see their version.';

  it("takes the new version back when the old one cannot be archived, and a second save repairs it", async () => {
    put(TABLE, stored(uuid(1), "Confidence"));
    holder.fake.counts.set(uuid(1), 3);
    holder.fake.refuse.set(`update ${TABLE}`, { code: "57014", message: "canceling statement due to timeout" });
    const changed = { custom_instruments: [form(uuid(1), "Confidence, second")] };
    await expect(save(changed)).rejects.toMatchObject({ message: "canceling statement due to timeout" });
    expect(rowsIn(TABLE)).toEqual([expect.objectContaining({ id: uuid(1), name: "Confidence", archived_at: null })]);

    holder.fake.refuse.clear();
    await save(changed);
    expect(rowsIn(TABLE)).toHaveLength(2);
    expect(active(TABLE)).toEqual([
      expect.objectContaining({ id: byId(uuid(1))?.superseded_by, name: "Confidence, second" }),
    ]);
  });

  it("gives the first reason when the new version cannot be taken back either", async () => {
    put(TABLE, stored(uuid(1), "Confidence"));
    holder.fake.counts.set(uuid(1), 3);
    holder.fake.refuse.set(`update ${TABLE}`, { code: "57014", message: "canceling statement due to timeout" });
    holder.fake.refuse.set(`delete ${TABLE}`, { code: "42501", message: "permission denied" });
    await expect(save({ custom_instruments: [form(uuid(1), "Confidence, second")] })).rejects.toMatchObject({
      message: "canceling statement due to timeout",
    });
    expect(holder.fake.log).toContain(`delete ${TABLE}`);
  });

  /** Somebody else's save, which archives uuid(1) in favour of uuid(2). */
  const theirs = () => {
    Object.assign(byId(uuid(1))!, { archived_at: OLD, superseded_by: uuid(2) });
    rowsIn(TABLE).push(stored(uuid(2), "Confidence, theirs", { archived_at: null, superseded_by: null }));
  };

  it("keeps somebody else's new version when both changed the same questionnaire", async () => {
    put(TABLE, stored(uuid(1), "Confidence"));
    holder.fake.counts.set(uuid(1), 3);
    holder.fake.before.set(`update ${TABLE}`, theirs);
    await expect(save({ custom_instruments: [form(uuid(1), "Confidence, mine")] })).rejects.toThrow(RELOAD);
    expect(rowsIn(TABLE).map((r) => r.id)).toEqual([uuid(1), uuid(2)]);
    expect(byId(uuid(1))).toMatchObject({ name: "Confidence", archived_at: OLD, superseded_by: uuid(2) });
    expect(active(TABLE)).toEqual([expect.objectContaining({ id: uuid(2), name: "Confidence, theirs" })]);
  });

  it("removing one that somebody else has just archived is no error, and keeps their date", async () => {
    put(TABLE, stored(uuid(1), "Confidence"));
    holder.fake.counts.set(uuid(1), 3);
    holder.fake.before.set(`update ${TABLE}`, () => Object.assign(byId(uuid(1))!, { archived_at: OLD }));
    await save({ custom_instruments: [] });
    expect(rowsIn(TABLE)).toEqual([expect.objectContaining({ id: uuid(1), archived_at: OLD })]);
  });

  it.each([
    ["removed", () => void (holder.fake.tables[TABLE] = [])],
    ["replaced", theirs],
  ])("does not report a change as saved when somebody else has just %s the questionnaire", async (_what, elsewhere) => {
    put(TABLE, stored(uuid(1), "Confidence"));
    holder.fake.before.set(`update ${TABLE}`, elsewhere);
    await expect(save({ custom_instruments: [form(uuid(1), "Confidence, mine")] })).rejects.toThrow(RELOAD);
    expect(rowsIn(TABLE).map((r) => r.name)).not.toContain("Confidence, mine");
  });

  it("two saves from a form that still holds a removed questionnaire make one new one, linked", async () => {
    put(TABLE, stored(uuid(1), "Confidence", { archived_at: OLD }));
    await save({ custom_instruments: [form(uuid(1), "Confidence, back")] });
    const next = active(TABLE)[0].id;
    await save({ custom_instruments: [form(uuid(1), "Confidence, back again")] });
    expect(rowsIn(TABLE)).toHaveLength(2);
    expect(active(TABLE)).toEqual([expect.objectContaining({ id: next, name: "Confidence, back again" })]);
    expect(byId(uuid(1))).toMatchObject({ name: "Confidence", archived_at: OLD, superseded_by: next });
  });

  it("links the last version when an earlier one of a removed questionnaire comes back", async () => {
    put(
      TABLE,
      stored(uuid(1), "Confidence", { archived_at: OLD, superseded_by: uuid(2) }),
      stored(uuid(2), "Confidence, second", { archived_at: OLD }),
    );
    const form1 = { custom_instruments: [form(uuid(1), "Confidence, back")] };
    await save(form1);
    await save(form1);
    expect(rowsIn(TABLE)).toHaveLength(3);
    expect(byId(uuid(1))?.superseded_by).toBe(uuid(2));
    expect(active(TABLE)).toEqual([expect.objectContaining({ id: byId(uuid(2))?.superseded_by })]);
  });

  it("passes on any other reason a questionnaire was not removed", async () => {
    put(TABLE, stored(uuid(1), "Confidence"));
    holder.fake.refuse.set(`delete ${TABLE}`, { code: "42501", message: "permission denied" });
    await expect(save({ custom_instruments: [] })).rejects.toMatchObject({ message: "permission denied" });
  });

  it("never sends what only the database sets, even when the form holds the whole row", async () => {
    put(TABLE, stored(uuid(1), "Answered"), stored(uuid(2), "Draft", { sort_order: 1 }));
    holder.fake.counts.set(uuid(1), 3);
    const whole = { revision: 7, archived_at: null, superseded_by: null, created_at: OLD };
    await save({
      custom_instruments: [
        { ...form(uuid(1), "Answered, changed"), ...whole },
        { ...form(uuid(2), "Draft, changed", 1), ...whole },
        { ...form(uuid(3), "New", 2), ...whole },
      ],
    });
    const content = ["template_id", "sort_order", ...Object.keys(questionnaire("x"))].sort();
    const keys = (row: Row) => Object.keys(row).filter((k) => k !== "id").sort();
    expect(sentTo("insert").map(keys)).toEqual([content, content]);
    expect(sentTo("update").map(keys)).toEqual([content, ["archived_at", "superseded_by"]]);
  });

  it("says under which new ids it saved the rows of the form", async () => {
    put(
      TABLE,
      stored(uuid(1), "Answered"),
      stored(uuid(2), "Draft", { sort_order: 1 }),
      stored(uuid(3), "Removed", { sort_order: 2, archived_at: OLD }),
    );
    holder.fake.counts.set(uuid(1), 3);
    const renamed = await save({
      custom_instruments: [
        form(uuid(1), "Answered, changed"),
        form(uuid(2), "Draft, changed", 1),
        form(uuid(3), "Removed, back", 2),
        form(uuid(4), "New", 3),
      ],
    });
    // A draft and a new row keep their ids, so they are not listed.
    expect([...renamed!]).toEqual([
      [uuid(1), byId(uuid(1))?.superseded_by],
      [uuid(3), byId(uuid(3))?.superseded_by],
    ]);
  });

  it("says where a form's old id went when the wording is as the new version has it", async () => {
    put(TABLE, stored(uuid(1), "Confidence", { archived_at: OLD, superseded_by: uuid(2) }), stored(uuid(2), "Confidence"));
    expect([...(await save({ custom_instruments: [form(uuid(1), "Confidence")] }))!]).toEqual([[uuid(1), uuid(2)]]);
  });

  it("leaves no second version when the reply to the successor's insert is lost", async () => {
    put(TABLE, stored(uuid(1), "Confidence"));
    holder.fake.counts.set(uuid(1), 3);
    holder.fake.lost.add(`insert ${TABLE}`);
    await expect(save({ custom_instruments: [form(uuid(1), "Confidence, second")] })).rejects.toMatchObject({
      message: "Failed to fetch",
    });
    expect(rowsIn(TABLE)).toEqual([expect.objectContaining({ id: uuid(1), archived_at: null })]);
  });

  it("goes on when only the reply to archiving the old version is lost", async () => {
    put(TABLE, stored(uuid(1), "Confidence"));
    holder.fake.counts.set(uuid(1), 3);
    holder.fake.lost.add(`update ${TABLE}`);
    await save({ custom_instruments: [form(uuid(1), "Confidence, second")] });
    const next = byId(uuid(1))?.superseded_by;
    expect(byId(uuid(1))?.archived_at).toBeTruthy();
    expect(active(TABLE)).toEqual([expect.objectContaining({ id: next, name: "Confidence, second" })]);
  });

  it("keeps the new version when it cannot be read whether the old one was archived", async () => {
    put(TABLE, stored(uuid(1), "Confidence"));
    holder.fake.counts.set(uuid(1), 3);
    holder.fake.lost.add(`update ${TABLE}`);
    holder.fake.before.set(`update ${TABLE}`, () => holder.fake.failReads.add(TABLE));
    await expect(save({ custom_instruments: [form(uuid(1), "Confidence, second")] })).rejects.toThrow(
      'The connection was lost while "Confidence, second" was being saved. Save again, or it may be asked twice.',
    );
    expect(active(TABLE)).toEqual([expect.objectContaining({ name: "Confidence, second" })]);
  });

  it("leaves one version in force when the same form is saved again after that", async () => {
    put(TABLE, stored(uuid(1), "Confidence"));
    holder.fake.counts.set(uuid(1), 3);
    // The archiving itself fails too, so both versions stay in force.
    holder.fake.refuse.set(`update ${TABLE}`, { code: "", message: "Failed to fetch" });
    holder.fake.before.set(`update ${TABLE}`, () => holder.fake.failReads.add(TABLE));
    const same = { custom_instruments: [form(uuid(1), "Confidence, second")] };
    await expect(save(same)).rejects.toThrow("Save again, or it may be asked twice.");
    expect(active(TABLE)).toHaveLength(2);
    holder.fake.refuse.clear();
    holder.fake.failReads.clear();
    await save(same);
    expect(active(TABLE)).toEqual([expect.objectContaining({ name: "Confidence, second" })]);
    expect(byId(uuid(1))?.superseded_by).toBe(active(TABLE)[0].id);
  });

  it.each([
    ["linked theirs first", () => {
      Object.assign(byId(uuid(1))!, { superseded_by: uuid(9) });
      holder.fake.tables[TABLE].push({ ...stored(uuid(9), "Confidence, theirs"), archived_at: null, superseded_by: null });
    }, undefined],
    ["could not be linked", undefined, { code: "42501", message: "permission denied" }],
  ])("removes its new row when a brought-back questionnaire %s", async (_what, elsewhere, refusal) => {
    put(TABLE, stored(uuid(1), "Confidence", { archived_at: OLD }));
    if (elsewhere) holder.fake.before.set(`update ${TABLE}`, elsewhere);
    if (refusal) holder.fake.refuse.set(`update ${TABLE}`, refusal);
    await expect(save({ custom_instruments: [form(uuid(1), "Confidence, mine")] })).rejects.toThrow(
      refusal ? refusal.message : RELOAD,
    );
    expect(rowsIn(TABLE).map((r) => r.name)).not.toContain("Confidence, mine");
  });

  it("creates a template with its questionnaires, under the ids of the form", async () => {
    const { result } = renderHook(() => useCreateTemplate(), { wrapper });
    const created = await result.current.mutateAsync({
      name: "Tickets", groups: [], tasks: [], error_types: [], questions: [], participant_fields: [],
      custom_instruments: [form(uuid(1), " Confidence "), form(undefined, "Trust", 1)],
    });
    expect(rowsIn(TABLE)).toMatchObject([
      { id: uuid(1), template_id: created.id, sort_order: 0, ...questionnaire("Confidence") },
      { id: expect.stringMatching(UUID), template_id: created.id, sort_order: 1, ...questionnaire("Trust") },
    ]);
    expect(sentTo("insert").some((r) => "revision" in r)).toBe(false);
  });
});

describe("duplicating a template", () => {
  it("copies the questionnaires still in the protocol", async () => {
    const whole = { template_id: TEMPLATE, superseded_by: null, created_at: "2026-01-01T00:00:00Z" };
    holder.fake.tables.templates = [
      {
        id: TEMPLATE, name: "Tickets", instruments: [], task_groups: [], template_tasks: [],
        template_error_types: [], template_questions: [], template_participant_fields: [], template_codes: [],
        custom_instruments: [
          { id: uuid(1), ...whole, ...questionnaire("Old"), sort_order: 0, revision: 1, archived_at: "2026-01-02T00:00:00Z" },
          { id: uuid(2), ...whole, ...questionnaire("Confidence"), sort_order: 1, revision: 4, archived_at: null },
        ],
      },
    ];
    const { result } = renderHook(() => useDuplicateTemplate(), { wrapper });
    const copy = await result.current.mutateAsync(TEMPLATE);
    expect(rowsIn("custom_instruments")).toHaveLength(1);
    const [row] = rowsIn("custom_instruments");
    expect(row).toMatchObject({ template_id: copy, sort_order: 1, ...questionnaire("Confidence") });
    expect(row.id).not.toBe(uuid(2));
    const [sent] = holder.fake.sent.filter((s) => s.call === "insert custom_instruments").flatMap((s) => s.values);
    for (const key of ["revision", "archived_at", "superseded_by"]) expect(sent).not.toHaveProperty(key);
  });

  it("copies only what is still in the protocol", async () => {
    const old = { archived_at: "2026-01-01T00:00:00Z" };
    const now = { archived_at: null };
    holder.fake.tables.templates = [
      {
        id: TEMPLATE, name: "Meters", instruments: [], task_groups: [],
        template_tasks: [
          {
            id: TASK, name: "Read the meters", sort_order: 0, group_id: null,
            task_questions: [
              { id: uuid(1), question_text: "Old meter", question_type: "number", sort_order: 0, ...old },
              { id: uuid(2), question_text: "Meter 1", question_type: "number", answer_timing: "during", sort_order: 0, ...now },
            ],
          },
        ],
        template_error_types: [
          { id: uuid(3), code: "X", label: "Old error", ...old },
          { id: uuid(4), code: "E", label: "Wrong meter", ...now },
        ],
        template_questions: [
          { id: uuid(5), question_text: "Old interview question", sort_order: 0, ...old },
          { id: uuid(6), question_text: "How was it?", sort_order: 0, ...now },
        ],
        template_participant_fields: [], template_codes: [],
      },
    ];
    holder.fake.tables.template_tasks = [];
    const { result } = renderHook(() => useDuplicateTemplate(), { wrapper });
    await result.current.mutateAsync(TEMPLATE);
    expect(rowsIn("task_questions").map((r) => r.question_text)).toEqual(["Meter 1"]);
    expect(rowsIn("template_error_types").map((r) => r.label)).toEqual(["Wrong meter"]);
    expect(rowsIn("template_questions").map((r) => r.question_text)).toEqual(["How was it?"]);
  });

  it("copies nothing from a table where everything is archived", async () => {
    holder.fake.tables.templates = [
      {
        id: TEMPLATE, name: "Meters", instruments: [], task_groups: [], template_tasks: [],
        template_error_types: [{ id: uuid(3), code: "X", label: "Old error", archived_at: "2026-01-01T00:00:00Z" }],
        template_questions: [], template_participant_fields: [], template_codes: [],
      },
    ];
    const { result } = renderHook(() => useDuplicateTemplate(), { wrapper });
    await result.current.mutateAsync(TEMPLATE);
    expect(rowsIn("template_error_types")).toEqual([]);
    expect(holder.fake.log).not.toContain("insert template_error_types");
  });

  /** The copy's consent text, when the original belongs to `owner`. */
  const copiedConsent = async (owner: string) => {
    holder.fake.tables.templates = [
      {
        id: TEMPLATE, name: "Meters", user_id: owner, consent_text: "You can stop at any time. Contact: Ana.",
        instruments: [], task_groups: [], template_tasks: [],
        template_error_types: [], template_questions: [], template_participant_fields: [], template_codes: [],
      },
    ];
    const { result } = renderHook(() => useDuplicateTemplate(), { wrapper });
    await result.current.mutateAsync(TEMPLATE);
    return rowsIn("templates").find((r) => r.name === "Meters (copy)")?.consent_text;
  };

  it("keeps the consent text of one's own template", async () => {
    expect(await copiedConsent("user")).toBe("You can stop at any time. Contact: Ana.");
  });

  it("leaves out someone else's consent text, which names their contacts", async () => {
    expect(await copiedConsent("90000000-0000-4000-8000-000000000009")).toBeNull();
  });
});

describe("a new template of which a part cannot be written", () => {
  const whole = {
    name: "Tickets",
    groups: [{ id: uuid(20), name: "Main", sort_order: 0 }],
    tasks: [{
      id: uuid(21), group_id: uuid(20), name: "Buy", description: null, optimal_time_seconds: null, optimal_actions: null,
      is_practice: false, sort_order: 0,
      task_questions: [{ question_text: "Easy?", question_type: "open", answer_timing: "after", options: null, rating_min: null, rating_max: null, sort_order: 0 }],
    }],
    error_types: [{ code: "E1", label: "Wrong ticket" }],
    questions: [{ question_text: "Anything else?", sort_order: 0 }],
    participant_fields: [{ label: "Age", field_type: "number", options: null, rating_min: null, rating_max: null, sort_order: 0 }],
    custom_instruments: [],
  } as never;
  const create = () => renderHook(() => useCreateTemplate(), { wrapper }).result.current.mutateAsync(whole);
  const names = () => rowsIn("templates").map((r) => r.name);

  it.each([
    "task_groups", "template_tasks", "task_questions", "template_error_types", "template_questions", "template_participant_fields",
  ])("leaves no template behind when %s fails, and says why", async (table) => {
    holder.fake.failWrites.add(table);
    await expect(create()).rejects.toMatchObject({ message: `could not write ${table}` });
    expect(names()).toEqual(["Meters"]);
  });

  it("leaves none when the template arrived and only the reply was lost", async () => {
    holder.fake.lost.add("insert templates");
    await expect(create()).rejects.toMatchObject({ message: "Failed to fetch" });
    expect(names()).toEqual(["Meters"]);
  });

  it("says which one stays when it cannot be removed either", async () => {
    holder.fake.failWrites.add("template_questions");
    holder.fake.refuse.set("delete templates", { code: "", message: "Failed to fetch" });
    await expect(create()).rejects.toThrow(/could not write template_questions.*unfinished template called "Tickets"/);
  });

  it("does the same for a copy", async () => {
    holder.fake.tables.templates = [{
      id: TEMPLATE, name: "Meters", instruments: [], task_groups: [], template_tasks: [], template_error_types: [],
      template_questions: [{ id: uuid(30), question_text: "Why?", sort_order: 0, archived_at: null }],
      template_participant_fields: [], template_codes: [], custom_instruments: [],
    }];
    holder.fake.failWrites.add("template_questions");
    const copy = () =>
      renderHook(() => useDuplicateTemplate(), { wrapper }).result.current.mutateAsync(TEMPLATE).catch((e) => e);
    expect(duplicateFailure(await copy())).toBe("Failed to duplicate template");
    expect(names()).toEqual(["Meters"]);
    holder.fake.refuse.set("delete templates", { code: "", message: "Failed to fetch" });
    expect(duplicateFailure(await copy())).toMatch(/unfinished template called "Meters \(copy\)"/);
  });
});
