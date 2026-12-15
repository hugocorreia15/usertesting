import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import type { ParticipantLiveTaskResult } from "@/lib/participant-live";

/**
 * Two tabs on one tablet. They share storage and nothing else, so each writes
 * over the other's copy. Every tab here has its own copy of the hook's modules,
 * as in a browser, and its own connection.
 */
type Row = Record<string, unknown>;
interface Stored { sender: string; order: number; text: string | null }

const server = {
  rows: new Map<string, Stored>(),
  resetAt: null as string | null,
};

/** The database as one tab reaches it: rules 3 and 6 of the trigger, which drop a row without an error. */
const clientFor = (connection: { online: boolean }) => ({
  from: () => ({
    upsert: (rows: Row[]) => ({
      abortSignal: async () => {
        if (!connection.online) return { error: { message: "offline" } };
        for (const r of rows) {
          const at = Date.parse(r.last_changed_at as string);
          if (server.resetAt && at < Date.parse(server.resetAt)) continue;
          const old = server.rows.get(r.question_id as string);
          const order = r.sender_order as number;
          if (old && old.sender === r.sender_id && order <= old.order) continue;
          server.rows.set(r.question_id as string, {
            sender: r.sender_id as string, order, text: r.answer_text as string | null,
          });
        }
        return { error: null };
      },
    }),
  }),
});

const START = Date.parse("2026-01-01T10:00:00Z");
const KEY = "avalux-steps-tr1";
const storage = () =>
  JSON.parse(localStorage.getItem(KEY) ?? "null") as null | {
    resetAt: string | null;
    senderId: string;
    answers: Record<string, { text: string; sent: boolean; order: number }>;
  };
const stored = () =>
  Object.fromEntries(Object.entries(storage()?.answers ?? {}).map(([q, a]) => [q, a.text]));
const inDatabase = () =>
  Object.fromEntries([...server.rows].map(([q, r]) => [q, r.text]));

/** The task as a poll would bring it now. */
function polled(over: Partial<ParticipantLiveTaskResult> = {}): ParticipantLiveTaskResult {
  return {
    id: "tr1",
    sort_order: 0,
    seq_rating: null,
    completion_status: null,
    reset_at: server.resetAt,
    template_tasks: { id: "t", name: "Task", description: null, task_questions: [] },
    task_question_answers: [...server.rows].map(([question_id, r]) => ({
      id: question_id,
      question_id,
      answer_text: r.text,
      number_value: 1,
      not_understood: false,
      first_answered_at: "2026-01-01T10:00:00Z",
    })) as unknown as ParticipantLiveTaskResult["task_question_answers"],
    ...over,
  };
}

async function openTab(task = polled()) {
  const connection = { online: true };
  vi.resetModules();
  vi.doMock("@/lib/supabase", () => ({ supabase: clientFor(connection) }));
  const { useDuringAnswers } = await import("../use-during-answers");
  let props = { taskResults: [task], activeTaskResultId: "tr1" as string | null };
  const reads: (() => void)[] = [];
  const held = { hold: false };
  const tab = renderHook(
    (p: typeof props) =>
      useDuringAnswers({
        ...p,
        // The session read again after a reset: the next poll comes with it.
        refresh: () =>
          new Promise<void>((done) => {
            const finish = () => {
              poll();
              done();
            };
            if (held.hold) reads.push(finish);
            else finish();
          }),
      }),
    { initialProps: props },
  );
  function poll(over: Partial<ParticipantLiveTaskResult> = {}, active: string | null = "tr1") {
    props = { taskResults: [polled(over)], activeTaskResultId: active };
    tab.rerender(props);
  }
  return {
    connection,
    held,
    finishReads: () => act(async () => reads.splice(0).forEach((f) => f())),
    poll: (...args: Parameters<typeof poll>) => act(async () => poll(...args)),
    type: (q: string, text: string) =>
      act(() => {
        // The clock moves between taps, as it does for a person.
        vi.setSystemTime(Date.now() + 10);
        tab.result.current.setAnswer(q, { text, notUnderstood: false });
      }),
    shown: () =>
      Object.fromEntries(Object.entries(tab.result.current.values).map(([q, v]) => [q, v.text])),
    status: () => tab.result.current.status,
    close: () => tab.unmount(),
  };
}

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(START);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  localStorage.clear();
  server.rows.clear();
  server.resetAt = null;
});

describe("two tabs on one tablet", () => {
  it("keep each other's unsent answers when they fill in different fields", async () => {
    const older = await openTab();
    const newer = await openTab();
    older.connection.online = newer.connection.online = false;
    await newer.type("q2", "2");
    await older.type("q1", "1");
    expect(stored()).toEqual({ q1: "1", q2: "2" });
    await newer.type("q4", "4");
    await older.type("q3", "3");
    expect(stored()).toEqual({ q1: "1", q2: "2", q3: "3", q4: "4" });

    // Both closed while offline: the next page sends all four.
    older.close();
    newer.close();
    const next = await openTab();
    await pass(0);
    expect(inDatabase()).toEqual({ q1: "1", q2: "2", q3: "3", q4: "4" });
    expect(next.status()).toBe("saved");
  });

  it("keep the later value of a field typed in both", async () => {
    const older = await openTab();
    const newer = await openTab();
    older.connection.online = newer.connection.online = false;
    await older.type("q1", "3");
    await newer.type("q1", "4");
    await older.type("q2", "2");
    expect(stored()).toEqual({ q1: "4", q2: "2" });
    expect(older.shown()).toEqual({ q1: "4", q2: "2" });
    older.connection.online = true;
    await pass(5000);
    expect(inDatabase()).toEqual({ q1: "4", q2: "2" });

    // And the other way round: a value typed here is later than the other's.
    await older.type("q1", "5");
    expect(stored().q1).toBe("5");
  });

  it("send under one sender, also when both were open before the first tap", async () => {
    const older = await openTab();
    const newer = await openTab();
    older.connection.online = false;
    await older.type("q1", "3");
    await newer.type("q1", "4");
    await pass(400);
    expect(inDatabase()).toEqual({ q1: "4" });
    // Under two senders the database could not tell that 3 is the older value.
    older.connection.online = true;
    await pass(5000);
    expect(inDatabase()).toEqual({ q1: "4" });
  });

  it("do not show a value as saved that the database dropped for a newer one", async () => {
    const older = await openTab();
    const newer = await openTab();
    older.connection.online = false;
    await older.type("q1", "3");
    await newer.type("q1", "4");
    await pass(400);
    older.connection.online = true;
    await pass(5000);
    expect(older.status()).toBe("saved");
    expect(older.shown()).toEqual({ q1: "4" });
    expect(stored()).toEqual({ q1: "4" });
  });

  it("do not let a key that changes nothing write over the other tab's value", async () => {
    const older = await openTab();
    await older.type("q1", "3");
    const newer = await openTab();
    await newer.type("q1", "4");
    await older.type("q1", "3");
    expect(stored()).toEqual({ q1: "4" });
  });

  it("start from their own copy when storage was cleared in between", async () => {
    const tab = await openTab();
    await tab.type("q1", "1");
    await pass(400);
    localStorage.clear();
    await tab.type("q2", "2");
    expect(stored()).toEqual({ q1: "1", q2: "2" });
    await pass(400);
    expect(inDatabase()).toEqual({ q1: "1", q2: "2" });
  });

  it("do not clear a closed task while the other tab's answer is unsent, and send it", async () => {
    const older = await openTab();
    const newer = await openTab();
    await older.type("q1", "1");
    await pass(400);
    newer.connection.online = false;
    await newer.type("q2", "2");
    newer.close();
    await older.poll({ completion_status: "success" }, null);
    expect(stored()).toEqual({ q1: "1", q2: "2" });
    await pass(400);
    expect(inDatabase()).toEqual({ q1: "1", q2: "2" });
    expect(storage()).toBeNull();
  });
});

describe("two tabs and a reset between their saves", () => {
  /** Both tabs hold q1, the evaluator resets, and only the first tab has seen it. */
  async function resetSeenByOne(over: { q1Sent: boolean }) {
    const aware = await openTab();
    const behind = await openTab();
    await aware.type("q1", "1");
    await behind.type("q0", "0"); // so that tab has q1 in its copy as well
    if (over.q1Sent) await pass(400);
    vi.setSystemTime(Date.now() + 1000);
    server.rows.clear();
    server.resetAt = new Date(Date.now()).toISOString();
    vi.setSystemTime(Date.now() + 1000);
    await aware.poll();
    await pass(0);
    return { aware, behind };
  }

  it("does not bring back what the reset discarded", async () => {
    const { aware, behind } = await resetSeenByOne({ q1Sent: true });
    expect(aware.shown()).toEqual({});
    await behind.type("q2", "2");
    expect(stored().q1).toBe("1"); // the copy of the tab that is behind
    await aware.type("q3", "3");
    expect(aware.shown()).toEqual({ q2: "2", q3: "3" });
    expect(Object.keys(stored()).sort()).toEqual(["q2", "q3"]);
    await pass(400);
    expect(inDatabase()).toEqual({ q2: "2", q3: "3" });
    // Read again and discarded: the server's values are shown.
    expect(aware.shown()).toEqual({ q2: "2", q3: "3" });
    expect(storage()?.resetAt).toBe(server.resetAt);
  });

  it("does not show an answer as saved that the database refused as older than the reset", async () => {
    const aware = await openTab();
    const behind = await openTab();
    await aware.type("q1", "1");
    await pass(400);
    behind.connection.online = false;
    await behind.type("q2", "2");
    vi.setSystemTime(Date.now() + 1000);
    server.rows.clear();
    server.resetAt = new Date(Date.now()).toISOString();
    vi.setSystemTime(Date.now() + 1000);
    aware.held.hold = true;
    await aware.poll();
    await pass(400);
    // Sent by this tab and refused. It stays until the session was read again.
    expect(inDatabase()).toEqual({});
    await aware.finishReads();
    expect(aware.shown()).toEqual({});
    expect(stored()).toEqual({});
    await behind.type("q3", "3");
    await aware.type("q4", "4");
    expect(aware.shown()).toEqual({ q3: "3", q4: "4" });
    // The other tab notices as well, and agrees.
    behind.connection.online = true;
    await behind.poll();
    await pass(5000);
    aware.held.hold = false;
    await aware.finishReads();
    await pass(5000);
    expect(inDatabase()).toEqual({ q3: "3", q4: "4" });
    await behind.poll();
    expect(behind.shown()).toEqual({ q3: "3", q4: "4" });
    expect(aware.shown()).toEqual({ q3: "3", q4: "4" });
  });

  it("shows the newer value of a tab that has not seen the reset but has sent it already", async () => {
    const { aware, behind } = await resetSeenByOne({ q1Sent: true });
    await aware.type("q1", "12");
    await pass(400);
    await behind.type("q1", "13");
    await pass(400);
    expect(inDatabase()).toEqual({ q1: "13" });
    await aware.type("q2", "2");
    await pass(400);
    await pass(0);
    expect(aware.status()).toBe("saved");
    expect(aware.shown()).toEqual({ q1: "13", q2: "2" });
  });

  it("shows the newer value of a tab that sent it and then discarded its own copy", async () => {
    const { aware, behind } = await resetSeenByOne({ q1Sent: true });
    await aware.type("q1", "12");
    await behind.type("q1", "13");
    await pass(400);
    await behind.poll(); // notices the reset: what it had sent leaves its copy
    expect(behind.shown()).toEqual({ q1: "13" });
    await aware.type("q2", "2");
    await pass(400);
    await pass(0);
    expect(inDatabase()).toEqual({ q1: "13", q2: "2" });
    expect(aware.shown()).toEqual({ q1: "13", q2: "2" });
  });

  it("starts the reset again after a reload that came before it was done", async () => {
    const aware = await openTab();
    const behind = await openTab();
    await aware.type("q1", "1");
    await pass(400);
    behind.connection.online = false;
    vi.setSystemTime(Date.now() + 1000);
    const resetAt = new Date(Date.now()).toISOString();
    await behind.type("q2", "2");
    server.rows.clear();
    server.resetAt = new Date(Date.parse(resetAt) + 1000).toISOString();
    vi.setSystemTime(Date.now() + 2000);
    await aware.poll();
    await aware.type("q3", "3");
    aware.close();
    behind.close();
    const next = await openTab();
    await pass(400);
    await pass(0);
    expect(inDatabase()).toEqual({ q3: "3" });
    expect(next.shown()).toEqual({ q3: "3" });
  });

  it("sends an answer the other tab stored while the session is read again, before discarding", async () => {
    const tab = await openTab();
    const other = await openTab();
    tab.connection.online = false;
    await tab.type("q1", "1");
    vi.setSystemTime(Date.now() + 1000);
    server.resetAt = new Date(Date.now()).toISOString();
    vi.setSystemTime(Date.now() + 1000);
    await tab.poll();
    tab.held.hold = true;
    tab.connection.online = true;
    await pass(5000); // q1 is sent and refused, and the read is open
    other.connection.online = false;
    await other.type("q2", "2");
    await tab.finishReads();
    expect(stored().q2).toBe("2");
    await pass(400);
    expect(inDatabase()).toEqual({ q2: "2" });
    tab.held.hold = false;
    await tab.finishReads();
    await pass(0);
    expect(tab.shown()).toEqual({ q2: "2" });
    expect(stored()).toEqual({});
  });
});
