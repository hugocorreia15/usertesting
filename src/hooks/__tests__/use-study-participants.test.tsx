import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

/**
 * The names an issue must not carry are only complete if every session of the
 * study was read, so the database's own count is asked for on both sides of the
 * read, and nothing held from before is taken for current.
 */
const server = vi.hoisted(() => ({
  log: [] as unknown[],
  counts: [] as (number | null)[],
  rows: [] as unknown[],
  countError: null as { message: string } | null,
  readError: null as { message: string } | null,
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    rpc: async (name: string, args: unknown) => {
      server.log.push([name, args]);
      return { data: server.counts.shift() ?? null, error: server.countError };
    },
    from: (table: string) => ({
      select: (columns: string) => ({
        eq: async (column: string, value: string) => {
          server.log.push([table, columns, column, value]);
          return { data: server.rows, error: server.readError };
        },
      }),
    }),
  },
}));

import { useStudyParticipants } from "../use-sessions";

const ROWS = [{ participant_id: "a", participants: { name: "Inês Duarte" } }];
const KEY = ["study-participants", "tpl", []];

afterEach(() => {
  cleanup();
  Object.assign(server, { log: [], counts: [], rows: [], countError: null, readError: null });
});

function setup(seed?: unknown) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } });
  if (seed) qc.setQueryData(KEY, seed);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  return renderHook(({ written }) => useStudyParticipants("tpl", written), {
    wrapper,
    initialProps: { written: [] as string[] },
  });
}

describe("useStudyParticipants", () => {
  it("counts the study's sessions before and after reading them", async () => {
    server.counts = [1, 1];
    server.rows = ROWS;
    const { result } = setup();
    await waitFor(() => expect(result.current.data).toEqual({ sessions: ROWS, total: 1 }));
    expect(server.log).toEqual([
      ["study_session_count", { tid: "tpl" }],
      ["test_sessions", "participant_id, participants(name)", "template_id", "tpl"],
      ["study_session_count", { tid: "tpl" }],
    ]);
  });

  it.each([
    ["created", [1, 2]],
    ["deleted", [2, 1]],
  ])("has no total when a session is %s while it reads", async (_, counts) => {
    server.counts = [...counts];
    server.rows = ROWS;
    const { result } = setup();
    await waitFor(() => expect(result.current.data?.total).toBeNull());
  });

  it.each(["countError", "readError"] as const)("fails on a %s", async (which) => {
    server.counts = [1, 1];
    server[which] = { message: "nope" };
    const { result } = setup();
    await waitFor(() => expect(result.current.isError).toBe(true));
  });

  it("reads again when the page opens, however fresh what is held", async () => {
    server.counts = [1, 1];
    server.rows = ROWS;
    const { result } = setup({ sessions: [], total: 0 });
    expect(result.current.fetchStatus).toBe("fetching");
    await waitFor(() => expect(result.current.data?.total).toBe(1));
  });

  it("reads again, once, when what is written changes, and holds nothing from before", async () => {
    server.counts = [1, 1, 1, 1];
    server.rows = ROWS;
    const { result, rerender } = setup();
    await waitFor(() => expect(result.current.data?.total).toBe(1));

    rerender({ written: ["Marta gave up"] });
    expect(result.current.data).toBeUndefined();
    expect(result.current.fetchStatus).toBe("fetching");
    await waitFor(() => expect(result.current.data?.total).toBe(1));

    rerender({ written: ["Marta gave up"] });
    expect(result.current.fetchStatus).toBe("idle");
    expect(server.log).toHaveLength(6);
  });
});
