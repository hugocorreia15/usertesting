import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

/**
 * The reset stamps the task first, so the database refuses answers older than
 * it before the old ones are deleted. The other way round, a late answer could
 * land between the delete and the stamp and survive.
 */
const calls = vi.hoisted(() => ({
  log: [] as string[],
  updates: [] as Record<string, unknown>[],
  failOn: null as string | null,
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: (table: string) => ({
      update: (values: Record<string, unknown>) => ({
        eq: async () => {
          calls.log.push(`update ${table}`);
          calls.updates.push(values);
          return { error: calls.failOn === `update ${table}` ? { message: "no" } : null };
        },
      }),
      delete: () => ({
        eq: async () => {
          calls.log.push(`delete ${table}`);
          return { error: calls.failOn === `delete ${table}` ? { message: "no" } : null };
        },
      }),
    }),
  },
}));

import { useResetTaskResult } from "../use-sessions";

afterEach(() => {
  cleanup();
  calls.log.length = 0;
  calls.updates.length = 0;
  calls.failOn = null;
});

function setup() {
  const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  const invalidate = vi.spyOn(qc, "invalidateQueries");
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  return { ...renderHook(() => useResetTaskResult(), { wrapper }), invalidate };
}

describe("useResetTaskResult", () => {
  it("updates task_results before it deletes anything, with reset_at set and the list cleared", async () => {
    const { result } = setup();
    await result.current.mutateAsync("r1");
    expect(calls.log[0]).toBe("update task_results");
    expect(calls.log).toEqual([
      "update task_results",
      "delete task_question_answers",
      "delete error_logs",
      "delete hesitation_logs",
    ]);
    expect(calls.updates[0]).toMatchObject({
      completion_status: null,
      seq_rating: null,
      during_question_ids: null,
    });
    expect(typeof calls.updates[0].reset_at).toBe("string");
  });

  it("reads the panel's answers again after a reset", async () => {
    const { result, invalidate } = setup();
    await result.current.mutateAsync("r1");
    await waitFor(() =>
      expect(invalidate).toHaveBeenCalledWith({ queryKey: ["during-answers"] }),
    );
  });

  it("fails when a step fails, and still reads the cached session and panel again", async () => {
    calls.failOn = "delete error_logs";
    const { result, invalidate } = setup();
    await expect(result.current.mutateAsync("r1")).rejects.toBeTruthy();
    // Part of the task is already stamped and cleared, so what is cached is stale.
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ["during-answers"] }));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["sessions"] });
  });

  it("deletes nothing when the first update fails", async () => {
    calls.failOn = "update task_results";
    const { result } = setup();
    await expect(result.current.mutateAsync("r1")).rejects.toBeTruthy();
    expect(calls.log).toEqual(["update task_results"]);
  });
});
