// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

/**
 * The template page reads its sessions again every 5 s. A database that embeds
 * the questionnaires where the select asks for them, as PostgREST does, shows
 * what each of those reads asks for and what comes out of it.
 */
const server = vi.hoisted(() => ({
  requests: [] as { table: string; columns: string; filter: unknown[]; range?: number[] }[],
  sessions: [] as Record<string, unknown>[],
  questionnaires: [] as Record<string, unknown>[],
  failing: null as string | null,
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: (table: string) => ({
      select: (columns: string) => {
        const request = { table, columns: columns.replace(/\s/g, ""), filter: [] as unknown[], range: undefined as number[] | undefined };
        server.requests.push(request);
        const of = (templateId: unknown) =>
          server.questionnaires.filter((q) => q.template_id === templateId);
        const reply = () => {
          if (server.failing === table) return { data: null, error: new Error(`${table} is down`) };
          const templateId = request.filter[1];
          if (table === "custom_instruments") return { data: of(templateId), error: null };
          const embeds = request.columns.includes("custom_instruments(*)");
          const data = server.sessions
            .filter((s) => s.template_id === templateId)
            // At most a thousand rows an answer, whatever is asked, like the server.
            .slice(request.range?.[0] ?? 0, (request.range?.[1] ?? 999) + 1)
            .map((s) => ({
              ...s,
              templates:
                s.templates && embeds
                  ? { ...(s.templates as object), custom_instruments: of(s.template_id) }
                  : s.templates,
            }));
          return { data, error: null };
        };
        const chain = {
          eq: (...filter: unknown[]) => ((request.filter = filter), chain),
          order: () => chain,
          range: (from: number, to: number) => ((request.range = [from, Math.min(to, from + 999)]), chain),
          then: (done: (r: unknown) => unknown, failed?: (e: unknown) => unknown) =>
            Promise.resolve(structuredClone(reply())).then(done, failed),
        };
        return chain;
      },
    }),
  },
}));

import { useSessionsByTemplateWithRelations, useSessionsRealtime } from "../use-sessions";

const v1 = { id: "v1", template_id: "t", name: "Trust", archived_at: "2026-02-01", superseded_by: "v2" };
const v2 = { id: "v2", template_id: "t", name: "Trust", archived_at: null, superseded_by: null };
const session = (id: string, templates: object | null = { id: "t", name: "Tickets" }) => ({
  id,
  template_id: "t",
  templates,
  instrument_answers: [{ instrument: "custom:v1", item_number: 1, score: 4 }],
});

let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={client}>{children}</QueryClientProvider>
);
const read = async (templateId = "t") => {
  const { result } = renderHook(() => useSessionsByTemplateWithRelations(templateId), { wrapper });
  await waitFor(() => expect(result.current.isFetching).toBe(false));
  return result.current;
};

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  server.requests.length = 0;
  server.sessions = [session("s2"), session("s1")];
  server.questionnaires = [v1, v2, { ...v2, id: "x", template_id: "other" }];
  server.failing = null;
});
afterEach(() => {
  cleanup();
  client.clear();
  vi.useRealTimers();
});

describe("useSessionsByTemplateWithRelations", () => {
  it("gives each session its template with every version of its questionnaires", async () => {
    const templates = { id: "t", name: "Tickets", custom_instruments: [v1, v2] };
    expect((await read()).data).toEqual([session("s2", templates), session("s1", templates)]);
  });

  it("gives an empty list, not nothing, where the template has none", async () => {
    server.questionnaires = [];
    const templates = { id: "t", name: "Tickets", custom_instruments: [] };
    expect((await read()).data).toEqual([session("s2", templates), session("s1", templates)]);
  });

  it("leaves a template that may not be read as it is", async () => {
    server.sessions = [session("s1", null)];
    expect((await read()).data).toEqual([session("s1", null)]);
  });

  it("reads a template without sessions as an empty list", async () => {
    server.sessions = [];
    const { data, isError } = await read();
    expect(data).toEqual([]);
    expect(isError).toBe(false);
  });

  it("reads every session of a template with more than a thousand, each once", async () => {
    server.sessions = Array.from({ length: 2000 }, (_, i) => session(`s${i}`));
    const { data } = await read();
    expect(new Set(data?.map((s) => s.id)).size).toBe(2000);
    expect(data).toHaveLength(2000);
  });

  it.each(["test_sessions", "custom_instruments"])("fails when %s cannot be read", async (table) => {
    server.failing = table;
    const { data, error } = await read();
    expect(data).toBeUndefined();
    expect(error?.message).toBe(`${table} is down`);
  });

  it("reads the questionnaires once per refresh, however many sessions there are", async () => {
    vi.useFakeTimers();
    server.sessions = Array.from({ length: 30 }, (_, i) => session(`s${i}`));
    const { result } = renderHook(
      () => {
        useSessionsRealtime();
        return useSessionsByTemplateWithRelations("t");
      },
      { wrapper },
    );
    await act(() => vi.advanceTimersByTimeAsync(100));
    const once = [
      ["custom_instruments", ["template_id", "t"]],
      ["test_sessions", ["template_id", "t"]],
    ];
    const asked = () => server.requests.map((r) => [r.table, r.filter]).sort();
    expect(asked()).toEqual(once);
    expect(server.requests.find((r) => r.table === "test_sessions")!.columns).not.toContain(
      "custom_instruments",
    );

    server.requests.length = 0;
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    expect(asked()).toEqual(once);
    expect(result.current.data).toHaveLength(30);
  });
});
