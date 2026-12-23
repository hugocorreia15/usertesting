import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

/**
 * An answer can arrive long after the task was closed, when an offline tablet
 * reconnects. A page that still shows "Blank" then invites the evaluator to fill
 * it in, and that correction locks the participant's number out for good.
 */
const server = vi.hoisted(() => ({
  session: { reads: 0, columns: "", value: null as unknown, failNext: 0 },
  answers: { reads: 0, columns: "", ids: [] as unknown[] },
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: (table: string) => ({
      select: (columns: string) =>
        table === "task_question_answers"
          ? {
              in: async (_column: string, ids: unknown[]) => {
                server.answers.reads++;
                server.answers.columns = columns;
                server.answers.ids = ids;
                return { data: server.session.value ? rowsOf(server.session.value) : [], error: null };
              },
            }
          : {
              eq: () => ({
                single: async () => {
                  server.session.reads++;
                  server.session.columns = columns;
                  if (server.session.failNext > 0) {
                    server.session.failNext--;
                    return { data: null, error: new Error("down") };
                  }
                  return { data: structuredClone(server.session.value), error: null };
                },
              }),
            },
    }),
  },
}));

import { useOpenSession } from "../use-sessions";

type Answer = { id: string; received_at: string | null };
function rowsOf(session: unknown) {
  return (session as ReturnType<typeof makeSession>).task_results.flatMap((t) =>
    t.task_question_answers.map(({ id, received_at }) => ({ id, received_at })),
  );
}
const makeSession = (answers: Answer[], over: { join_code?: string | null; timing?: string } = {}) => ({
  id: "s",
  join_code: "join_code" in over ? over.join_code : "abc",
  task_results: [
    { id: "tr1", template_tasks: { task_questions: [{ id: "q1", answer_timing: over.timing ?? "during" }] }, task_question_answers: answers },
    { id: "tr2", template_tasks: { task_questions: [] }, task_question_answers: [] as Answer[] },
  ],
});

let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={client}>{children}</QueryClientProvider>
);
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const open = async () => {
  const hook = renderHook(() => useOpenSession("s"), { wrapper });
  await pass(50);
  return hook;
};

beforeEach(() => {
  vi.useFakeTimers();
  client = new QueryClient({ defaultOptions: { queries: { staleTime: 60_000, retry: false } } });
  Object.assign(server.session, { reads: 0, value: makeSession([]), failNext: 0 });
  Object.assign(server.answers, { reads: 0, columns: "", ids: [] });
});
afterEach(() => {
  cleanup();
  client.clear();
  vi.useRealTimers();
});

describe("a session page", () => {
  it("reads the session again when it opens, showing the kept copy meanwhile", async () => {
    const first = await open();
    first.unmount();
    server.session.value = makeSession([{ id: "a1", received_at: "t1" }]);
    const second = renderHook(() => useOpenSession("s"), { wrapper });
    expect(second.result.current.data).toBeTruthy(); // well inside the 60 s of staleTime
    expect(second.result.current.isLoading).toBe(false);
    await pass(50);
    expect(server.session.reads).toBe(2);
    expect(second.result.current.data?.task_results[0].task_question_answers).toHaveLength(1);
  });

  it("reads every version of the template's own questionnaires", async () => {
    await open();
    // Unfiltered: a session is shown in the words of the version it answered.
    expect(server.session.columns.replace(/\s/g, "")).toContain("templates(*,custom_instruments(*))");
  });

  it("asks only for ids and arrival times every 10 s, and never repeats the session itself", async () => {
    server.session.value = makeSession([{ id: "a1", received_at: "t1" }]);
    await open();
    await pass(60_000);
    expect(server.answers.reads).toBeGreaterThanOrEqual(6);
    expect(server.answers.reads).toBeLessThanOrEqual(8);
    expect(server.answers.columns.replace(/\s/g, "")).toBe("id,received_at");
    expect(server.answers.ids).toEqual(["tr1", "tr2"]);
    expect(server.session.reads).toBe(1);
  });

  it.each([
    ["an answer arrives", [{ id: "a1", received_at: "t1" }, { id: "a2", received_at: "t2" }]],
    ["one is sent again", [{ id: "a1", received_at: "t9" }]],
    ["one is deleted by a reset", []],
  ])("reads the session once more when %s", async (_name, after) => {
    server.session.value = makeSession([{ id: "a1", received_at: "t1" }]);
    const { result } = await open();
    server.session.value = makeSession(after);
    await pass(10_100);
    expect(result.current.data?.task_results[0].task_question_answers).toEqual(after);
    expect(server.session.reads).toBe(2);
    await pass(60_000);
    expect(server.session.reads).toBe(2);
  });

  it("tries again at the next check when that read fails", async () => {
    const { result } = await open();
    server.session.value = makeSession([{ id: "a1", received_at: "t1" }]);
    server.session.failNext = 1;
    await pass(10_100);
    expect(server.session.reads).toBe(2);
    expect(result.current.data?.task_results[0].task_question_answers).toHaveLength(0);
    await pass(10_000);
    expect(server.session.reads).toBe(3);
    expect(result.current.data?.task_results[0].task_question_answers).toHaveLength(1);
  });

  it.each([
    ["without during-task questions", { timing: "after" }],
    ["without a join code", { join_code: null }],
  ])("makes no extra request for a session %s", async (_name, over) => {
    server.session.value = makeSession([{ id: "a1", received_at: null }], over);
    await open();
    await pass(60_000);
    expect(server.answers.reads).toBe(0);
    expect(server.session.reads).toBe(1);
  });

  it.each([
    ["without during-task questions", { timing: "after" }],
    ["without a join code", { join_code: null }],
  ])("does not read a kept session %s again when it opens", async (_name, over) => {
    server.session.value = makeSession([], over);
    (await open()).unmount();
    await pass(5_000);
    await open();
    expect(server.session.reads).toBe(1);
  });

  it("stops asking when it closes", async () => {
    const { unmount } = await open();
    unmount();
    const before = server.answers.reads;
    await pass(60_000);
    expect(server.answers.reads).toBe(before);
  });
});
