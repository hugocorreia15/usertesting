import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";

/**
 * What the review hooks ask the database for, and what they make of its
 * answers. An error is a plain object with a message, as postgrest-js returns.
 */
type Reply = { data: unknown; error: { message: string } | null };

const db = vi.hoisted(() => ({
  log: [] as unknown[][],
  reply: { data: null, error: null } as { data: unknown; error: { message: string } | null },
  /** Answers given before `reply`, one per read. */
  pages: [] as { data: unknown; error: { message: string } | null }[],
}));

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/lib/supabase", () => ({
  supabase: {
    rpc: async (...args: unknown[]): Promise<Reply> => {
      db.log.push(["rpc", ...args]);
      return db.reply;
    },
    from: (table: string) => {
      db.log.push(["from", table]);
      const chain: Record<string, unknown> = {
        then: (resolve: (r: Reply) => unknown) =>
          Promise.resolve(db.pages.shift() ?? db.reply).then(resolve),
      };
      for (const method of ["select", "eq", "in", "order", "range"]) {
        chain[method] = (...args: unknown[]) => {
          db.log.push([method, ...args]);
          return chain;
        };
      }
      return chain;
    },
  },
}));

import { toast } from "sonner";
import {
  fetchSessionReviewsForSessions,
  readReviewPosts,
  useOnSessionTeam,
  useReviewAtStake,
  usePostSessionReview,
  useSessionReview,
  useSessionReviewCount,
} from "../use-session-review";

let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={client}>{children}</QueryClientProvider>
);

beforeEach(() => {
  vi.clearAllMocks();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  db.log.length = 0;
  db.pages = [];
  db.reply = { data: null, error: null };
});
afterEach(() => {
  cleanup();
  client.clear();
});

describe("usePostSessionReview", () => {
  const input = {
    sessionId: "s1",
    body: "  text\n",
    decision: "redo" as const,
    taskId: "k2",
    timerSeconds: 65,
  };

  it("sends the trimmed text and every argument, and returns the new id", async () => {
    db.reply = { data: "m9", error: null };
    const { result } = renderHook(() => usePostSessionReview(), { wrapper });
    await expect(result.current.mutateAsync(input)).resolves.toBe("m9");
    expect(db.log).toEqual([
      [
        "rpc",
        "post_session_review",
        { sid: "s1", body_in: "text", decision_in: "redo", task_in: "k2", timer_seconds_in: 65 },
      ],
    ]);
  });

  it("has the thread, the count and the class overview read again", async () => {
    const touched = [
      ["session-review", "s1"],
      ["session-review-count", "s1"],
      ["class-overview", "o1"],
    ];
    const other = ["session-review", "s2"];
    for (const key of [...touched, other]) client.setQueryData(key, []);
    const { result } = renderHook(() => usePostSessionReview(), { wrapper });
    await result.current.mutateAsync(input);
    for (const key of touched) expect(client.getQueryState(key)?.isInvalidated).toBe(true);
    expect(client.getQueryState(other)?.isInvalidated).toBe(false);
  });

  it("fails with the server's message", async () => {
    db.reply = { data: null, error: { message: "session not found" } };
    const { result } = renderHook(() => usePostSessionReview(), { wrapper });
    await expect(result.current.mutateAsync(input)).rejects.toMatchObject({
      message: "session not found",
    });
  });
});

describe("while the thread is read again after a post", () => {
  afterEach(() => vi.useRealTimers());

  it("stays pending, but not for longer than ten seconds", async () => {
    vi.useFakeTimers();
    let read = async (): Promise<unknown> => [];
    const { result } = renderHook(
      () => ({
        post: usePostSessionReview(),
        thread: useQuery({ queryKey: ["session-review", "s1"], queryFn: () => read() }),
      }),
      { wrapper },
    );
    await act(() => vi.advanceTimersByTimeAsync(10));
    expect(result.current.thread.data).toEqual([]);

    // A connection that never answers.
    read = () => new Promise(() => {});
    act(() =>
      result.current.post.mutate({
        sessionId: "s1", body: "text", decision: null, taskId: null, timerSeconds: null,
      }),
    );
    await act(() => vi.advanceTimersByTimeAsync(9_000));
    expect(result.current.post.isPending).toBe(true);
    await act(() => vi.advanceTimersByTimeAsync(1_100));
    expect(result.current.post.isSuccess).toBe(true);
  });

  it("says at once that a post failed, also after the page is left", async () => {
    vi.useFakeTimers();
    const { result, unmount } = renderHook(() => usePostSessionReview(), { wrapper });
    db.reply = { data: null, error: { message: "session not found" } };
    act(() =>
      result.current.mutate({
        sessionId: "s1", body: "text", decision: null, taskId: null, timerSeconds: null,
      }),
    );
    unmount();
    await act(() => vi.advanceTimersByTimeAsync(10));
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledWith("session not found");
  });
});

describe("useSessionReview", () => {
  it("reads one session's thread in order", async () => {
    db.reply = { data: [{ id: "m1" }], error: null };
    const { result } = renderHook(() => useSessionReview("s1", true), { wrapper });
    await waitFor(() => expect(result.current.data).toEqual([{ id: "m1" }]));
    expect(db.log).toEqual([
      ["from", "session_review_messages"],
      ["select", "*"],
      ["eq", "session_id", "s1"],
      ["order", "seq", { ascending: true }],
    ]);
  });

  it("asks nothing while it is not enabled", () => {
    renderHook(() => useSessionReview("s1", false), { wrapper });
    renderHook(() => useSessionReviewCount("s1", false), { wrapper });
    renderHook(() => useOnSessionTeam("s1", false), { wrapper });
    renderHook(() => useSessionReview(undefined, true), { wrapper });
    expect(db.log).toEqual([]);
  });

  it("is an error when it cannot be read, not an empty thread", async () => {
    db.reply = { data: null, error: { message: "no such table" } };
    const { result } = renderHook(() => useSessionReview("s1", true), { wrapper });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.data).toBeUndefined();
  });
});

describe("useSessionReviewCount", () => {
  it.each([
    [null, 0],
    [3, 3],
  ])("reads %s as %s", async (data, count) => {
    db.reply = { data, error: null };
    const { result } = renderHook(() => useSessionReviewCount("s1", true), { wrapper });
    await waitFor(() => expect(result.current.data).toBe(count));
    expect(db.log).toEqual([["rpc", "session_review_count", { sid: "s1" }]]);
  });

  it("is an error when it cannot be read, not zero", async () => {
    db.reply = { data: null, error: { message: "no such function" } };
    const { result } = renderHook(() => useSessionReviewCount("s1", true), { wrapper });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.data).toBeUndefined();
  });
});

describe("useReviewAtStake", () => {
  it("gives the number of posts and the latest decision that can be read", async () => {
    db.reply = { data: 3, error: null };
    db.pages = [
      { data: [{ seq: 1, decision: "redo" }, { seq: 2, decision: null }, { seq: 3, decision: "fine" }], error: null },
    ];
    const { result } = renderHook(() => useReviewAtStake("s1", true), { wrapper });
    await waitFor(() => expect(result.current.data).toEqual({ posts: 3, decision: "fine" }));
  });

  it("knows of a review it may not read", async () => {
    db.reply = { data: 2, error: null };
    db.pages = [{ data: [], error: null }];
    const { result } = renderHook(() => useReviewAtStake("s1", true), { wrapper });
    await waitFor(() => expect(result.current.data).toEqual({ posts: 2, decision: null }));
  });

  it("is an error when it cannot be read, and asks nothing while closed", async () => {
    renderHook(() => useReviewAtStake("s1", false), { wrapper });
    expect(db.log).toEqual([]);
    db.reply = { data: null, error: { message: "offline" } };
    const { result } = renderHook(() => useReviewAtStake("s1", true), { wrapper });
    await waitFor(() => expect(result.current.isError).toBe(true));
  });
});

describe("useOnSessionTeam", () => {
  it.each([
    [true, true],
    [false, false],
    [null, false],
  ])("reads %s as %s", async (data, onTeam) => {
    db.reply = { data, error: null };
    const { result } = renderHook(() => useOnSessionTeam("s1", true), { wrapper });
    await waitFor(() => expect(result.current.data).toBe(onTeam));
    expect(db.log).toEqual([["rpc", "on_session_team", { sid: "s1" }]]);
  });

  it("has no answer when the call fails", async () => {
    db.reply = { data: null, error: { message: "timeout" } };
    const { result } = renderHook(() => useOnSessionTeam("s1", true), { wrapper });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.data).toBeUndefined();
  });
});

describe("readReviewPosts", () => {
  const asked = (method: string) => db.log.filter(([m]) => m === method).map(([, ...args]) => args);

  it("goes on until a page is short", async () => {
    const page = (n: number) => ({ data: Array.from({ length: n }, (_, i) => ({ seq: i })), error: null });
    db.pages = [page(1000), page(1000), page(3)];
    await expect(readReviewPosts(["s1"], "seq")).resolves.toHaveLength(2003);
    expect(asked("range")).toEqual([[0, 999], [1000, 1999], [2000, 2999]]);
  });

  it("asks about a hundred sessions at a time", async () => {
    const ids = Array.from({ length: 201 }, (_, i) => `s${i}`);
    db.reply = { data: [{ seq: 1 }], error: null };
    await expect(readReviewPosts(ids, "seq")).resolves.toHaveLength(3);
    const lists = asked("in").map(([, list]) => list as string[]);
    expect(lists.map((l) => l.length)).toEqual([100, 100, 1]);
    expect(lists.flat()).toEqual(ids);
  });

  it("fails when a later page cannot be read, rather than give a part", async () => {
    db.pages = [{ data: Array.from({ length: 1000 }, () => ({})), error: null }];
    db.reply = { data: null, error: { message: "timeout" } };
    await expect(readReviewPosts(["s1"], "seq")).rejects.toMatchObject({ message: "timeout" });
  });
});

describe("fetchSessionReviewsForSessions", () => {
  it("makes no request for no sessions", async () => {
    await expect(fetchSessionReviewsForSessions([])).resolves.toEqual([]);
    expect(db.log).toEqual([]);
  });

  it("reads every column of the posts of these sessions", async () => {
    db.reply = { data: [{ id: "m1" }], error: null };
    await expect(fetchSessionReviewsForSessions(["s1", "s2"])).resolves.toEqual([{ id: "m1" }]);
    expect(db.log).toEqual([
      ["from", "session_review_messages"],
      ["select", "*"],
      ["in", "session_id", ["s1", "s2"]],
      ["order", "seq", { ascending: true }],
      ["range", 0, 999],
    ]);
  });

  it("fails when they cannot be read", async () => {
    db.reply = { data: null, error: { message: "timeout" } };
    await expect(fetchSessionReviewsForSessions(["s1"])).rejects.toMatchObject({ message: "timeout" });
  });
});
