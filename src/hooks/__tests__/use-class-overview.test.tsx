import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

/** What the class overview asks for about session reviews. */
const db = vi.hoisted(() => ({
  asked: {} as Record<string, unknown[][]>,
  failing: "",
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: (table: string) => {
      const log: unknown[][] = (db.asked[table] = []);
      const data = table === "test_sessions" ? [{ id: "s1", template_id: "t1", status: "completed" }] : [];
      const chain: Record<string, unknown> = {
        then: (ok: (r: unknown) => unknown) =>
          Promise.resolve(
            table === db.failing ? { data: null, error: { message: "timeout" } } : { data, error: null },
          ).then(ok),
      };
      for (const method of ["select", "eq", "in", "order", "range"]) {
        chain[method] = (...args: unknown[]) => {
          log.push([method, ...args]);
          return chain;
        };
      }
      return chain;
    },
  },
}));

import { useClassOverview } from "../use-class-overview";

const read = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderHook(() => useClassOverview("o1"), { wrapper }).result;
};

afterEach(() => {
  cleanup();
  db.failing = "";
});

describe("useClassOverview", () => {
  it("reads the reviews of completed sessions in pages, without their text", async () => {
    const result = read();
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(db.asked.session_review_messages).toEqual([
      ["select", "session_id, seq, author_role, decision"],
      ["in", "session_id", ["s1"]],
      ["order", "seq", { ascending: true }],
      ["range", 0, 999],
    ]);
  });

  it("fails with the reason when the reviews cannot be read", async () => {
    db.failing = "session_review_messages";
    const result = read();
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error?.message).toBe("timeout");
  });
});
