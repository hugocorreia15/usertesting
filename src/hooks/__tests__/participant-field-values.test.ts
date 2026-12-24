import { beforeEach, describe, expect, it, vi } from "vitest";

/** A table that, like the server, gives at most a thousand rows an answer. */
const db = vi.hoisted(() => ({
  rows: [] as { id: string; participant_id: string; field_id: string }[],
  asked: [] as string[][],
  fails: false,
}));
vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: () => ({
      select: () => ({
        in: (_column: string, ids: string[]) => ({
          order: () => ({
            range: async (from: number, to: number) => {
              db.asked.push(ids);
              if (db.fails) return { data: null, error: { message: "timeout" } };
              return { data: db.rows.filter((r) => ids.includes(r.participant_id)).slice(from, Math.min(to + 1, from + 1000)), error: null };
            },
          }),
        }),
      }),
    }),
  },
}));
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({}) }));

import { fetchParticipantFieldValues } from "../use-participants";

beforeEach(() => {
  db.rows = [];
  db.asked = [];
  db.fails = false;
});

describe("fetchParticipantFieldValues", () => {
  it("reads past a thousand rows and past a hundred participants, each once", async () => {
    const people = Array.from({ length: 150 }, (_, i) => `p${i}`);
    const fields = Array.from({ length: 12 }, (_, i) => `f${i}`);
    db.rows = people.flatMap((p) => fields.map((f) => ({ id: `${p}${f}`, participant_id: p, field_id: f })));
    const values = await fetchParticipantFieldValues([...people, ...people], fields);
    expect(new Set(values.map((v) => v.id)).size).toBe(1800);
    expect(values).toHaveLength(1800);
    expect(Math.max(...db.asked.map((ids) => ids.length))).toBe(100);
  });

  it("leaves out the fields of other templates, and asks nothing when there are none", async () => {
    db.rows = [
      { id: "1", participant_id: "p", field_id: "here" },
      { id: "2", participant_id: "p", field_id: "elsewhere" },
    ];
    expect((await fetchParticipantFieldValues(["p"], ["here"])).map((v) => v.id)).toEqual(["1"]);
    db.asked = [];
    expect(await fetchParticipantFieldValues(["p"], [])).toEqual([]);
    expect(db.asked).toEqual([]);
  });

  it("fails when a part cannot be read, so the export can say so", async () => {
    db.fails = true;
    await expect(fetchParticipantFieldValues(["p"], ["f"])).rejects.toMatchObject({ message: "timeout" });
  });
});
