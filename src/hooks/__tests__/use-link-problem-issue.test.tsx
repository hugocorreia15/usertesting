import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

/**
 * Row level security answers an update it refuses with no error and no row, so
 * the mutation asks for the row back and treats none as a failure.
 */
const calls = vi.hoisted(() => ({
  log: [] as unknown[][],
  rows: [{ id: "p1" }] as { id: string }[],
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: (table: string) => ({
      update: (values: Record<string, unknown>) => ({
        eq: (column: string, value: string) => ({
          select: async (columns: string) => {
            calls.log.push([table, values, column, value, columns]);
            return { data: calls.rows, error: null };
          },
        }),
      }),
    }),
  },
}));

import { useLinkProblemIssue } from "../use-synthesis";

const url = "https://github.com/acme/ticket-app/issues/12";

afterEach(() => {
  cleanup();
  calls.log.length = 0;
  calls.rows = [{ id: "p1" }];
});

function setup() {
  const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  const invalidate = vi.spyOn(qc, "invalidateQueries");
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  return { ...renderHook(() => useLinkProblemIssue(), { wrapper }), invalidate };
}

describe("useLinkProblemIssue", () => {
  it("writes the address to the predicted problem and refreshes the inspection", async () => {
    const { result, invalidate } = setup();
    await result.current.mutateAsync({ kind: "predicted", problemId: "p1", inspectionId: "i1", issueUrl: url });
    expect(calls.log).toEqual([["inspection_problems", { issue_url: url }, "id", "p1", "id"]]);
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ["inspection", "i1"] }));
  });

  it("writes the address to the test-only problem and refreshes the synthesis", async () => {
    const { result, invalidate } = setup();
    await result.current.mutateAsync({ kind: "test_only", problemId: "p1", templateId: "t1", issueUrl: url });
    expect(calls.log).toEqual([["test_problems", { issue_url: url }, "id", "p1", "id"]]);
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ["synthesis", "t1"] }));
  });

  it("removing the link writes null", async () => {
    const { result } = setup();
    await result.current.mutateAsync({ kind: "predicted", problemId: "p1", inspectionId: "i1", issueUrl: null });
    expect(calls.log[0][1]).toEqual({ issue_url: null });
  });

  it("an update that changed no row is reported, not shown as saved", async () => {
    calls.rows = [];
    const { result, invalidate } = setup();
    await expect(
      result.current.mutateAsync({ kind: "test_only", problemId: "p1", templateId: "t1", issueUrl: url }),
    ).rejects.toThrow("Could not link the issue. You may no longer have access to this problem.");
    expect(invalidate).not.toHaveBeenCalled();
  });
});
