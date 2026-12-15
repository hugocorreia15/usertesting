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

import { useDuplicateTemplate, useUpdateTemplate } from "../use-templates";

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

/** The three tables whose rows participants answer, each as the form sends them. */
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
] as const;

const keepTask = [{ id: TASK, name: "Read the meters", sort_order: 0, task_questions: [] }];

async function save(input: object) {
  const { result } = renderHook(() => useUpdateTemplate(), { wrapper });
  await result.current.mutateAsync({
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

describe("duplicating a template", () => {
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
