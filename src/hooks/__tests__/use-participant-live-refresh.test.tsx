import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider, onlineManager } from "@tanstack/react-query";
import type { ReactNode } from "react";

/**
 * `refresh` is what the sender waits on before it drops answers after a reset.
 * It must really read: reject when the read fails, and not resolve while
 * offline (invalidateQueries would, and answers would then vanish).
 */

const single = vi.hoisted(() => vi.fn());

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: () => ({ select: () => ({ eq: () => ({ single }) }) }),
    channel: () => ({ on: () => ({ on: () => ({ subscribe: () => ({}) }) }) }),
    removeChannel: () => {},
  },
}));

import { useParticipantLiveSession } from "../use-participant-sessions";

afterEach(() => {
  cleanup();
  single.mockReset();
  onlineManager.setOnline(true);
});

const wrapper = ({ children }: { children: ReactNode }) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
};

const row = { id: "s", status: "in_progress", task_results: [], templates: { instruments: [], template_questions: [] } };

async function loaded() {
  single.mockResolvedValue({ data: row, error: null });
  const hook = renderHook(() => useParticipantLiveSession("s"), { wrapper });
  await waitFor(() => expect(hook.result.current.isLoading).toBe(false));
  return hook;
}

describe("useParticipantLiveSession's refresh", () => {
  it("reads again and resolves when the read works", async () => {
    const { result } = await loaded();
    const before = single.mock.calls.length;
    await expect(result.current.refresh()).resolves.toBeUndefined();
    expect(single.mock.calls.length).toBeGreaterThan(before);
  });

  it("rejects when the read fails", async () => {
    const { result } = await loaded();
    single.mockResolvedValue({ data: null, error: new Error("down") });
    await expect(result.current.refresh()).rejects.toThrow("down");
  });

  it("does not resolve while offline", async () => {
    const { result } = await loaded();
    onlineManager.setOnline(false);
    const outcome = await Promise.race([
      result.current.refresh().then(() => "resolved", () => "rejected"),
      new Promise((r) => setTimeout(() => r("pending"), 150)),
    ]);
    expect(outcome).toBe("pending");
  });
});
