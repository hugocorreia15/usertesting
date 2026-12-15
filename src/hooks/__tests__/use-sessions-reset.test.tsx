import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider, QueryObserver } from "@tanstack/react-query";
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

const cleanups: (() => void)[] = [];

afterEach(() => {
  cleanups.splice(0).forEach((stop) => stop());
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
  return { ...renderHook(() => useResetTaskResult(), { wrapper }), invalidate, client: qc };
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

  it("is done only once the open session and the panel have been read again", async () => {
    // Until then the cockpit still holds the task as it was before the reset.
    const { result, client } = setup();
    const finish: Record<string, (v: string) => void> = {};
    for (const key of ["sessions", "during-answers"]) {
      const read = vi.fn(() =>
        read.mock.calls.length === 1
          ? Promise.resolve("old")
          : new Promise<string>((done) => (finish[key] = done)),
      );
      const observer = new QueryObserver(client, { queryKey: [key, "s"], queryFn: read, retry: false });
      cleanups.push(observer.subscribe(() => {}));
      await waitFor(() => expect(observer.getCurrentResult().data).toBe("old"));
    }
    const done = vi.fn();
    void result.current.mutateAsync("r1").then(done);
    await waitFor(() => expect(Object.keys(finish)).toEqual(["sessions", "during-answers"]));
    expect(done).not.toHaveBeenCalled();
    finish.sessions("new");
    await new Promise((r) => setTimeout(r, 20));
    expect(done).not.toHaveBeenCalled();
    finish["during-answers"]("new");
    await waitFor(() => expect(done).toHaveBeenCalled());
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
