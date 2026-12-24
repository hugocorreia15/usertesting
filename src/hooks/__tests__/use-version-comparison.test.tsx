import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

/**
 * One side of a comparison is read with the filters the Analytics page uses:
 * completed sessions that are not pilots. Pilots are only counted, so the page
 * can say how many were left out. Every call is recorded with its table, its
 * select string and options, and each filter.
 */
interface Call {
  table: string;
  select: string;
  options: { count?: string; head?: boolean } | undefined;
  filters: [column: string, value: unknown][];
  maybeSingle: boolean;
}
interface Reply {
  data: unknown;
  error: unknown;
  count?: number | null;
}

const db = vi.hoisted(() => ({
  calls: [] as Call[],
  template: null as unknown as Reply,
  sessions: null as unknown as Reply | Promise<Reply>,
  pilots: null as unknown as Reply,
  /** PostgREST resolves with `{ data, error }`; it does not reject. */
  replyFor(call: Call): Reply | Promise<Reply> {
    if (call.table === "templates") return this.template;
    return call.options?.head ? this.pilots : this.sessions;
  },
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: (table: string) => ({
      select: (select: string, options?: Call["options"]) => {
        const call: Call = { table, select, options, filters: [], maybeSingle: false };
        db.calls.push(call);
        const reply = () => Promise.resolve(db.replyFor(call));
        const builder = {
          eq: (column: string, value: unknown) => {
            call.filters.push([column, value]);
            return builder;
          },
          order: () => builder,
          range: () => builder,
          maybeSingle: () => {
            call.maybeSingle = true;
            return reply();
          },
          then: (ok: (r: Reply) => unknown, fail?: (e: unknown) => unknown) =>
            reply().then(ok, fail),
        };
        return builder;
      },
    }),
  },
}));

import { fetchComparisonSide, useComparisonSide } from "../use-version-comparison";

const TEMPLATE_SELECT =
  "id, name, instruments, template_tasks(id, name, sort_order, is_practice), custom_instruments(*)";
const SESSION_SELECT =
  "id, participant_id, task_results(task_id, completion_status, time_seconds, action_count, error_count, seq_rating), sus_answers(question_number, score), instrument_answers(instrument, item_number, score)";

const task = (id: string, name: string, sort_order: number, is_practice = false) => ({
  id,
  name,
  sort_order,
  is_practice,
});

function invented() {
  return {
    template: {
      data: {
        id: "tpl-v1",
        name: "Transit ticket app v1",
        instruments: ["sus"],
        template_tasks: [
          task("t-c", "Add a monthly pass", 1),
          task("t-p", "Open the app", 0, true),
          task("t-a", "Buy a single ticket to the airport", 1),
          task("t-d", "Read the next departures", 2),
        ],
      },
      error: null,
    } as Reply,
    sessions: {
      data: [
        {
          id: "s1",
          participant_id: "p1",
          task_results: [
            {
              task_id: "t-a",
              completion_status: "success",
              time_seconds: "12.50",
              action_count: 6,
              error_count: 0,
              seq_rating: 6,
            },
          ],
          sus_answers: [{ question_number: 1, score: 4 }],
          instrument_answers: [{ instrument: "nasa_tlx", item_number: 1, score: 35 }],
        },
        { id: "s2", participant_id: "p2", task_results: null, sus_answers: null },
      ],
      error: null,
    } as Reply,
    pilots: { data: null, count: 7, error: null } as Reply,
  };
}

function resetReplies() {
  Object.assign(db, invented());
}
resetReplies();

afterEach(() => {
  cleanup();
  db.calls.length = 0;
  resetReplies();
});

const sortedFilters = (call: Call) =>
  [...call.filters].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
const sessionsCall = () => db.calls.find((c) => c.table === "test_sessions" && !c.options?.head)!;
const pilotsCall = () => db.calls.find((c) => c.table === "test_sessions" && !!c.options?.head)!;

describe("fetchComparisonSide", () => {
  it("reads the template by id, one row or none, with its tasks", async () => {
    await fetchComparisonSide("tpl-v1");
    expect(db.calls[0]).toEqual({
      table: "templates",
      select: TEMPLATE_SELECT,
      options: undefined,
      filters: [["id", "tpl-v1"]],
      maybeSingle: true,
    });
  });

  it("reads only the completed sessions that are not pilots, with their results and answers", async () => {
    await fetchComparisonSide("tpl-v1");
    const call = sessionsCall();
    expect(call.select).toBe(SESSION_SELECT);
    expect(call.select).toContain("instrument_answers(");
    expect(call.select).toContain("sus_answers(");
    expect(call.options).toBeUndefined();
    expect(call.maybeSingle).toBe(false);
    expect(sortedFilters(call)).toEqual([
      ["is_pilot", false],
      ["status", "completed"],
      ["template_id", "tpl-v1"],
    ]);
  });

  it("counts the completed pilots without reading them", async () => {
    const side = await fetchComparisonSide("tpl-v1");
    const call = pilotsCall();
    expect(call.select).toBe("id");
    expect(call.options).toEqual({ count: "exact", head: true });
    expect(sortedFilters(call)).toEqual([
      ["is_pilot", true],
      ["status", "completed"],
      ["template_id", "tpl-v1"],
    ]);
    expect(side.pilotCount).toBe(7);
    expect(db.calls).toHaveLength(3);
  });

  it("returns every list of a session as an array, and times as they came", async () => {
    const side = await fetchComparisonSide("tpl-v1");
    expect(side.sessions).toEqual([
      {
        id: "s1",
        participant_id: "p1",
        task_results: [
          {
            task_id: "t-a",
            completion_status: "success",
            time_seconds: "12.50",
            action_count: 6,
            error_count: 0,
            seq_rating: 6,
          },
        ],
        sus_answers: [{ question_number: 1, score: 4 }],
        instrument_answers: [{ instrument: "nasa_tlx", item_number: 1, score: 35 }],
      },
      { id: "s2", participant_id: "p2", task_results: [], sus_answers: [], instrument_answers: [] },
    ]);
  });

  it("returns the template with its practice tasks, sorted by sort_order and then by id", async () => {
    // sort_order is not unique, so pairing must not depend on the order rows come back in.
    const side = await fetchComparisonSide("tpl-v1");
    expect(side.template).toMatchObject({
      id: "tpl-v1",
      name: "Transit ticket app v1",
      instruments: ["sus"],
    });
    const order = side.template!.template_tasks.map((t) => t.id);
    expect(order).toEqual(["t-p", "t-a", "t-c", "t-d"]);

    db.calls.length = 0;
    const rows = (db.template.data as { template_tasks: unknown[] }).template_tasks;
    rows.reverse();
    const again = await fetchComparisonSide("tpl-v1");
    expect(again.template!.template_tasks.map((t) => t.id)).toEqual(order);
  });

  it("gives empty lists for a template whose tasks, instruments and sessions come back null", async () => {
    db.template = {
      data: { id: "tpl-v1", name: "Transit ticket app v1", instruments: null, template_tasks: null },
      error: null,
    };
    db.sessions = { data: null, error: null };
    db.pilots = { data: null, count: 0, error: null };
    expect(await fetchComparisonSide("tpl-v1")).toEqual({
      template: { id: "tpl-v1", name: "Transit ticket app v1", instruments: [], template_tasks: [] },
      sessions: [],
      pilotCount: 0,
    });
  });

  it("keeps the template's own questionnaires in force, and no archived one", async () => {
    const own = (id: string, sort_order: number, archived_at: string | null = null) => ({
      id,
      name: "Confidence with the ticket app",
      sort_order,
      archived_at,
    });
    const reply = db.template.data as Record<string, unknown>;
    reply.custom_instruments = [
      own("q-c", 1),
      own("q-old", 0, "2026-02-01T00:00:00Z"),
      own("q-b", 1),
      own("q-a", 0),
    ];
    const side = await fetchComparisonSide("tpl-v1");
    expect(side.template!.custom_instruments!.map((q) => q.id)).toEqual(["q-c", "q-b", "q-a"]);
  });

  it("reads a template that comes back without the questionnaires field", async () => {
    const side = await fetchComparisonSide("tpl-v1");
    expect(side.template!.name).toBe("Transit ticket app v1");
    expect(side.template!.custom_instruments).toBeUndefined();
  });

  it("reads nothing else when the template does not come back", async () => {
    // Missing or not the reader's: the same answer, and no session read that could tell them apart.
    db.template = { data: null, error: null };
    expect(await fetchComparisonSide("tpl-hidden")).toEqual({
      template: null,
      sessions: [],
      pilotCount: 0,
    });
    expect(db.calls).toHaveLength(1);
  });

  it("starts the pilot count while the sessions are still being read", async () => {
    let release!: (r: Reply) => void;
    const full = db.sessions as Reply;
    db.sessions = new Promise<Reply>((done) => (release = done));
    const side = fetchComparisonSide("tpl-v1");
    await waitFor(() => expect(db.calls).toHaveLength(3));
    expect(db.calls[0].table).toBe("templates");
    expect(pilotsCall()).toBeDefined();
    release(full);
    expect((await side).sessions).toHaveLength(2);
  });

  it.each(["template", "sessions", "pilots"] as const)(
    "rejects when the %s read fails",
    async (which) => {
      const error = { message: "permission denied for table", code: "42501" };
      db[which] = { data: null, error };
      await expect(fetchComparisonSide("tpl-v1")).rejects.toBe(error);
    },
  );
});

describe("useComparisonSide", () => {
  function setup(templateId: string | undefined) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    return { ...renderHook(() => useComparisonSide(templateId), { wrapper }), client };
  }

  it("makes no request without an id", async () => {
    const { result } = setup(undefined);
    await new Promise((r) => setTimeout(r, 20));
    expect(db.calls).toHaveLength(0);
    expect(result.current.fetchStatus).toBe("idle");
    expect(result.current.data).toBeUndefined();
  });

  it("keeps a side under its own key", async () => {
    const { result, client } = setup("tpl-v1");
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(client.getQueryData(["comparison-side", "tpl-v1"])).toBe(result.current.data);
    expect(result.current.data?.template?.name).toBe("Transit ticket app v1");
    expect(result.current.data?.pilotCount).toBe(7);
  });

  it("is in error when a read fails, for the page to show", async () => {
    const error = { message: "permission denied for table", code: "42501" };
    db.sessions = { data: null, error };
    const { result } = setup("tpl-v1");
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error).toBe(error);
  });
});
