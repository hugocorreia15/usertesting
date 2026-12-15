import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";

type Reply = { error: { code?: string; message?: string } | null };

const upsert = vi.fn();
const abortSignal = vi.fn();

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: () => ({
      upsert: (...args: unknown[]) => {
        const settled = upsert(...args) as Promise<Reply>;
        return { abortSignal: (s: AbortSignal) => (abortSignal(s), settled) };
      },
    }),
  },
}));

import { useDuringAnswers } from "../use-during-answers";
import { loadLocalTask, saveLocalTask } from "@/lib/during-answers-store";
import type { ParticipantLiveTaskResult } from "@/lib/participant-live";

const OK: Reply = { error: null };
const SENDER = "3b1c1f3e-8f0e-4c53-9c63-2f1f5e0a7a11";

function tr(
  id: string,
  extra: Partial<ParticipantLiveTaskResult> = {},
): ParticipantLiveTaskResult {
  return {
    id,
    sort_order: 0,
    seq_rating: null,
    completion_status: null,
    reset_at: null,
    template_tasks: { id: `t-${id}`, name: "Task", description: null, task_questions: [] },
    task_question_answers: [],
    ...extra,
  };
}

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

const rowsOf = (call: number) => upsert.mock.calls[call][0] as Record<string, unknown>[];

type Props = { taskResults: ParticipantLiveTaskResult[]; activeTaskResultId: string | null };

const refresh = vi.fn<() => Promise<void>>();

const onQuestionGone = vi.fn();

function mount(props: Props, wrapper?: React.ComponentType<{ children: React.ReactNode }>) {
  return renderHook((p: Props) => useDuringAnswers({ ...p, refresh: () => refresh(), onQuestionGone }), { initialProps: props, wrapper });
}

const tap = (text: string, notUnderstood = false) => ({ text, notUnderstood });

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-01-01T10:00:00Z"));
  upsert.mockResolvedValue(OK);
  refresh.mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  upsert.mockReset();
  refresh.mockReset();
  onQuestionGone.mockReset();
  abortSignal.mockReset();
  localStorage.clear();
});

describe("useDuringAnswers", () => {
  it("stores a tap before any request and sends three quick taps once after 400 ms", async () => {
    const { result } = mount({ taskResults: [tr("tr1")], activeTaskResultId: "tr1" });
    act(() => result.current.setAnswer("q1", tap("1")));
    expect(loadLocalTask("tr1")?.answers.q1.text).toBe("1");
    expect(upsert).not.toHaveBeenCalled();
    act(() => result.current.setAnswer("q1", tap("12")));
    act(() => result.current.setAnswer("q1", tap("12½")));
    await act(() => vi.advanceTimersByTimeAsync(399));
    expect(upsert).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(upsert).toHaveBeenCalledTimes(1);
    expect(upsert.mock.calls[0][1]).toEqual({ onConflict: "task_result_id,question_id" });
    expect(rowsOf(0)).toHaveLength(1);
    expect(rowsOf(0)[0]).toMatchObject({ answer_text: "12½", number_value: 12.5 });
    expect(result.current.status).toBe("saved");
    expect(loadLocalTask("tr1")?.answers.q1.sent).toBe(true);
  });

  it("sends at once on flush and when the page is hidden", async () => {
    const { result } = mount({ taskResults: [tr("tr1")], activeTaskResultId: "tr1" });
    act(() => result.current.setAnswer("q1", tap("1")));
    await act(async () => result.current.flush());
    expect(upsert).toHaveBeenCalledTimes(1);

    act(() => result.current.setAnswer("q1", tap("2")));
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(upsert).toHaveBeenCalledTimes(2);

    act(() => result.current.setAnswer("q1", tap("3")));
    await act(async () => {
      window.dispatchEvent(new Event("pagehide"));
    });
    expect(upsert).toHaveBeenCalledTimes(3);
  });

  it("sends a value changed during a request in a second request, never two at once", async () => {
    const first = deferred<Reply>();
    upsert.mockReturnValueOnce(first.promise);
    const { result } = mount({ taskResults: [tr("tr1")], activeTaskResultId: "tr1" });
    act(() => result.current.setAnswer("q1", tap("1")));
    await act(() => vi.advanceTimersByTimeAsync(400));
    act(() => result.current.setAnswer("q1", tap("12")));
    await act(async () => result.current.flush());
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(upsert).toHaveBeenCalledTimes(1);

    await act(async () => first.resolve(OK));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(upsert).toHaveBeenCalledTimes(2);
    expect(rowsOf(1)[0]).toMatchObject({ answer_text: "12" });
    // The first request's success must not mark the newer value as sent.
    expect(result.current.status).toBe("saved");
    expect(loadLocalTask("tr1")?.answers.q1).toMatchObject({ text: "12", sent: true });
  });

  it("keeps a value that changed during a request unsent after that request", async () => {
    const first = deferred<Reply>();
    const second = deferred<Reply>();
    upsert.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const { result } = mount({ taskResults: [tr("tr1")], activeTaskResultId: "tr1" });
    act(() => result.current.setAnswer("q1", tap("1")));
    await act(() => vi.advanceTimersByTimeAsync(400));
    act(() => result.current.setAnswer("q1", tap("2")));
    await act(async () => first.resolve(OK));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(loadLocalTask("tr1")?.answers.q1.sent).toBe(false);
    expect(result.current.hasUnsent).toBe(true);
    await act(async () => second.resolve(OK));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(result.current.hasUnsent).toBe(false);
  });

  it("goes offline on a failure, retries after 5 s and on online, then saves", async () => {
    upsert.mockResolvedValueOnce({ error: { code: "XX", message: "network" } });
    const { result } = mount({ taskResults: [tr("tr1")], activeTaskResultId: "tr1" });
    act(() => result.current.setAnswer("q1", tap("1")));
    await act(() => vi.advanceTimersByTimeAsync(400));
    expect(result.current.status).toBe("offline");
    expect(loadLocalTask("tr1")?.answers.q1.sent).toBe(false);

    upsert.mockResolvedValueOnce({ error: { message: "still down" } });
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(upsert).toHaveBeenCalledTimes(2);
    expect(result.current.status).toBe("offline");

    await act(async () => {
      window.dispatchEvent(new Event("online"));
    });
    expect(upsert).toHaveBeenCalledTimes(3);
    expect(result.current.status).toBe("saved");
  });

  it("sends stored unsent answers after a reload and shows their values", async () => {
    saveLocalTask("tr1", {
      resetAt: null,
      senderId: SENDER,
      lastOrder: 2,
      answers: { q1: { text: "7", notUnderstood: false, firstAt: 1, lastAt: 2, order: 2, sent: false } },
    });
    const { result } = mount({ taskResults: [tr("tr1")], activeTaskResultId: "tr1" });
    expect(result.current.values.q1).toEqual({ text: "7", notUnderstood: false });
    expect(result.current.hasUnsent).toBe(true);
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(upsert).toHaveBeenCalledTimes(1);
    expect(rowsOf(0)[0]).toMatchObject({ question_id: "q1", answer_text: "7" });
    expect(result.current.status).toBe("saved");
  });

  it("never replaces a local value with a polled one, and fills fields without one", async () => {
    const { result, rerender } = mount({ taskResults: [tr("tr1")], activeTaskResultId: "tr1" });
    act(() => result.current.setAnswer("q1", tap("1")));
    await act(() => vi.advanceTimersByTimeAsync(400));
    upsert.mockClear();
    rerender({
      activeTaskResultId: "tr1",
      taskResults: [
        tr("tr1", {
          task_question_answers: [
            { id: "a1", task_result_id: "tr1", question_id: "q1", answer_text: "9", first_answered_at: "x" },
            { id: "a2", task_result_id: "tr1", question_id: "q2", answer_text: "4", first_answered_at: "x" },
          ] as ParticipantLiveTaskResult["task_question_answers"],
        }),
      ],
    });
    expect(result.current.values.q1.text).toBe("1");
    expect(result.current.values.q2).toEqual({ text: "4", notUnderstood: false });
    await act(() => vi.advanceTimersByTimeAsync(10000));
    expect(upsert).not.toHaveBeenCalled();
  });

  it("sends nothing and shows the server's values on a second device", async () => {
    const answers = [
      { id: "a1", task_result_id: "tr1", question_id: "q1", answer_text: "3", number_value: 3, first_answered_at: "x" },
    ] as ParticipantLiveTaskResult["task_question_answers"];
    const { result } = mount({
      taskResults: [tr("tr1", { task_question_answers: answers })],
      activeTaskResultId: "tr1",
    });
    await act(() => vi.advanceTimersByTimeAsync(10000));
    expect(upsert).not.toHaveBeenCalled();
    expect(result.current.values.q1).toEqual({ text: "3", notUnderstood: false });
    expect(result.current.status).toBe("saved");
  });

  it("does not change identity of values or resend when a poll brings a new array", async () => {
    const { result, rerender } = mount({ taskResults: [tr("tr1")], activeTaskResultId: "tr1" });
    act(() => result.current.setAnswer("q1", tap("1")));
    await act(() => vi.advanceTimersByTimeAsync(400));
    upsert.mockClear();
    const before = result.current.values;
    rerender({ taskResults: [tr("tr1")], activeTaskResultId: "tr1" });
    rerender({ taskResults: [tr("tr1")], activeTaskResultId: "tr1" });
    expect(result.current.values).toBe(before);
    await act(() => vi.advanceTimersByTimeAsync(10000));
    expect(upsert).not.toHaveBeenCalled();
  });

  it("still sends an answer to a question that is no longer in the task", async () => {
    const { result } = mount({ taskResults: [tr("tr1")], activeTaskResultId: "tr1" });
    act(() => result.current.setAnswer("gone", tap("2")));
    await act(() => vi.advanceTimersByTimeAsync(400));
    expect(rowsOf(0)[0]).toMatchObject({ question_id: "gone" });
  });

  it("ignores a value equal to the one shown and does nothing without an active task", async () => {
    const { result, rerender } = mount({ taskResults: [tr("tr1")], activeTaskResultId: "tr1" });
    act(() => result.current.setAnswer("q1", tap("")));
    expect(loadLocalTask("tr1")).toBeNull();
    rerender({ taskResults: [tr("tr1")], activeTaskResultId: null });
    act(() => result.current.setAnswer("q1", tap("5")));
    expect(loadLocalTask("tr1")).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(upsert).not.toHaveBeenCalled();
  });

  it("keeps the first time when a value changes again", async () => {
    const { result } = mount({ taskResults: [tr("tr1")], activeTaskResultId: "tr1" });
    act(() => result.current.setAnswer("q1", tap("1")));
    const first = loadLocalTask("tr1")!.answers.q1.firstAt;
    vi.advanceTimersByTime(5000);
    act(() => result.current.setAnswer("q1", tap("")));
    const a = loadLocalTask("tr1")!.answers.q1;
    expect(a.firstAt).toBe(first);
    expect(a.lastAt).toBeGreaterThan(first);
  });

  describe("reset", () => {
    const RESET = "2026-01-01T10:00:01Z";
    const RESET2 = "2026-01-01T10:00:02Z";
    const serverQ1 = [
      { id: "a", task_result_id: "tr1", question_id: "q1", answer_text: "1", first_answered_at: "x" },
    ] as ParticipantLiveTaskResult["task_question_answers"];
    const serverAccepted = [
      { id: "a", task_result_id: "tr1", question_id: "q1", answer_text: "7", number_value: 7, first_answered_at: "x" },
    ] as ParticipantLiveTaskResult["task_question_answers"];
    const afterReset = (answers = serverQ1, at = RESET) => [
      tr("tr1", { reset_at: at, task_question_answers: answers }),
    ];
    const entry = (text: string, sent: boolean, order = 2) => ({
      text, notUnderstood: false, firstAt: 1, lastAt: order, order, sent,
    });
    const stored = (answers: Record<string, ReturnType<typeof entry>>, lastOrder = 9) =>
      saveLocalTask("tr1", { resetAt: null, senderId: SENDER, lastOrder, answers });

    it("sends first, then reads the session again, and only then discards", async () => {
      const hold = deferred<Reply>();
      const read = deferred<void>();
      upsert.mockReturnValueOnce(hold.promise);
      refresh.mockReturnValueOnce(read.promise);
      const { result, rerender } = mount({ taskResults: [tr("tr1")], activeTaskResultId: "tr1" });
      act(() => result.current.setAnswer("q1", tap("7")));
      await act(() => vi.advanceTimersByTimeAsync(400));
      rerender({ activeTaskResultId: "tr1", taskResults: afterReset() });
      expect(refresh).not.toHaveBeenCalled();
      await act(async () => hold.resolve(OK));
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(refresh).toHaveBeenCalledTimes(1);
      // Polls may bring anything meanwhile: nothing is discarded before the read ends.
      rerender({ activeTaskResultId: "tr1", taskResults: afterReset() });
      rerender({ activeTaskResultId: "tr1", taskResults: afterReset(serverAccepted) });
      expect(result.current.values.q1.text).toBe("7");
      expect(loadLocalTask("tr1")?.answers.q1).toBeDefined();
      await act(async () => read.resolve());
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(loadLocalTask("tr1")?.answers).toEqual({});
      expect(loadLocalTask("tr1")?.resetAt).toBe(RESET);
      expect(result.current.hasUnsent).toBe(false);
    });

    it("shows a refused value's disappearance after the read, and accepts the same value again", async () => {
      stored({ q1: entry("7", false) });
      const { result, rerender } = mount({ taskResults: afterReset(), activeTaskResultId: "tr1" });
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(upsert).toHaveBeenCalledTimes(1);
      expect(refresh).toHaveBeenCalledTimes(1);
      // Equal polls: the database refused the write, so the server holds nothing new.
      rerender({ activeTaskResultId: "tr1", taskResults: afterReset() });
      expect(result.current.values.q1.text).toBe("1");
      act(() => result.current.setAnswer("q1", tap("7")));
      await act(async () => result.current.flush());
      expect(upsert).toHaveBeenCalledTimes(2);
      expect(rowsOf(1)[0]).toMatchObject({ answer_text: "7" });
    });

    it("never takes an accepted value off the screen", async () => {
      const read = deferred<void>();
      refresh.mockReturnValueOnce(read.promise);
      stored({ q1: entry("7", false) });
      const { result, rerender } = mount({ taskResults: afterReset(), activeTaskResultId: "tr1" });
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(result.current.values.q1.text).toBe("7");
      // The read delivers the server's row in the new data, then ends.
      rerender({ activeTaskResultId: "tr1", taskResults: afterReset(serverAccepted) });
      expect(result.current.values.q1.text).toBe("7");
      await act(async () => read.resolve());
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(result.current.values.q1).toEqual({ text: "7", notUnderstood: false });
    });

    it("discards a value that was already sent at once, without reading again", async () => {
      stored({ q1: entry("7", true) });
      const { result } = mount({ taskResults: afterReset(), activeTaskResultId: "tr1" });
      expect(loadLocalTask("tr1")?.answers).toEqual({});
      expect(loadLocalTask("tr1")?.resetAt).toBe(RESET);
      expect(result.current.values.q1.text).toBe("1");
      expect(upsert).not.toHaveBeenCalled();
      expect(refresh).not.toHaveBeenCalled();
    });

    it("keeps an entry changed after the reset was noticed and sends it", async () => {
      const first = deferred<Reply>();
      stored({ q1: entry("7", false) });
      upsert.mockReturnValueOnce(first.promise);
      const { result } = mount({ taskResults: afterReset(), activeTaskResultId: "tr1" });
      await act(() => vi.advanceTimersByTimeAsync(0));
      act(() => result.current.setAnswer("q1", tap("8")));
      await act(async () => first.resolve(OK));
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(rowsOf(1)[0]).toMatchObject({ answer_text: "8" });
      const after = loadLocalTask("tr1");
      expect(after?.resetAt).toBe(RESET);
      expect(after?.answers.q1).toMatchObject({ text: "8", sent: true });
    });

    it("retries the read after 5 s when it fails, without sending again", async () => {
      stored({ q1: entry("7", false) });
      refresh.mockRejectedValueOnce(new Error("offline"));
      mount({ taskResults: afterReset(), activeTaskResultId: "tr1" });
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(refresh).toHaveBeenCalledTimes(1);
      expect(loadLocalTask("tr1")?.answers.q1).toBeDefined();
      await act(() => vi.advanceTimersByTimeAsync(4999));
      expect(refresh).toHaveBeenCalledTimes(1);
      await act(() => vi.advanceTimersByTimeAsync(1));
      expect(refresh).toHaveBeenCalledTimes(2);
      expect(upsert).toHaveBeenCalledTimes(1);
      expect(loadLocalTask("tr1")?.answers).toEqual({});
    });

    it("lets a second reset replace the first while a read is open", async () => {
      const read1 = deferred<void>();
      const read2 = deferred<void>();
      refresh.mockReturnValueOnce(read1.promise).mockReturnValueOnce(read2.promise);
      stored({ q1: entry("7", false) });
      const { result, rerender } = mount({ taskResults: afterReset(), activeTaskResultId: "tr1" });
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(refresh).toHaveBeenCalledTimes(1);
      // A new tap, then a second reset noticed while the first read is open.
      act(() => result.current.setAnswer("q2", tap("5")));
      rerender({ activeTaskResultId: "tr1", taskResults: afterReset(serverQ1, RESET2) });
      await act(() => vi.advanceTimersByTimeAsync(400));
      expect(refresh).toHaveBeenCalledTimes(2);
      await act(async () => read1.resolve());
      await act(() => vi.advanceTimersByTimeAsync(0));
      // The first read's result is ignored.
      expect(loadLocalTask("tr1")?.resetAt).toBeNull();
      expect(loadLocalTask("tr1")?.answers.q2).toBeDefined();
      await act(async () => read2.resolve());
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(loadLocalTask("tr1")?.resetAt).toBe(RESET2);
      expect(loadLocalTask("tr1")?.answers).toEqual({});
    });

    it("ignores a read that ends after the view was closed, and writes nothing", async () => {
      const read = deferred<void>();
      refresh.mockReturnValueOnce(read.promise);
      stored({ q1: entry("7", false) });
      const { unmount } = mount({ taskResults: afterReset(), activeTaskResultId: "tr1" });
      await act(() => vi.advanceTimersByTimeAsync(0));
      unmount();
      await act(async () => read.resolve());
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(loadLocalTask("tr1")?.answers.q1).toBeDefined();
      expect(loadLocalTask("tr1")?.resetAt).toBeNull();
    });

    it("runs one retry chain only, and none after the view closed", async () => {
      stored({ q1: entry("7", false) });
      refresh.mockRejectedValue(new Error("offline"));
      const { rerender, unmount } = mount({ taskResults: afterReset(), activeTaskResultId: "tr1" });
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(refresh).toHaveBeenCalledTimes(1);
      // A poll starts a read while the retry timer is pending; it fails too.
      rerender({ activeTaskResultId: "tr1", taskResults: afterReset() });
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(refresh).toHaveBeenCalledTimes(2);
      await act(() => vi.advanceTimersByTimeAsync(5000));
      expect(refresh).toHaveBeenCalledTimes(3);
      unmount();
      const before = refresh.mock.calls.length;
      await act(() => vi.advanceTimersByTimeAsync(30000));
      expect(refresh).toHaveBeenCalledTimes(before);
      expect(vi.getTimerCount()).toBe(0);
    });

    it("compares a tap with the value on screen, not the old server value", async () => {
      const read = deferred<void>();
      refresh.mockReturnValueOnce(read.promise);
      stored({ q1: entry("7", false) });
      const { result } = mount({ taskResults: afterReset([]), activeTaskResultId: "tr1" });
      await act(() => vi.advanceTimersByTimeAsync(0));
      upsert.mockClear();
      expect(result.current.values.q1.text).toBe("7");
      // The read ends and the entry is discarded; the host has not rendered the new data yet.
      await act(async () => {
        read.resolve();
        for (let i = 0; i < 5; i++) await Promise.resolve();
        result.current.setAnswer("q1", tap(""));
      });
      await act(async () => result.current.flush());
      expect(upsert).toHaveBeenCalledTimes(1);
      expect(rowsOf(0)[0]).toMatchObject({ question_id: "q1", answer_text: null });
    });

    it("removes a closed task from storage once its reset is done", async () => {
      stored({ q1: entry("7", false) });
      mount({
        taskResults: [tr("tr1", { reset_at: RESET, completion_status: "completed" })],
        activeTaskResultId: null,
      });
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(refresh).toHaveBeenCalledTimes(1);
      expect(loadLocalTask("tr1")).toBeNull();
    });

    it("works with a real query whose equal polls keep the same data", async () => {
      stored({ q1: entry("7", false) });
      upsert.mockResolvedValue(OK);
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      let reads = 0;
      const hostHook = () => {
        const query = useQuery({
          queryKey: ["live"],
          // A new object each time; structural sharing hands back the same one.
          queryFn: async () => (reads++, [JSON.parse(JSON.stringify(afterReset()[0]))] as ParticipantLiveTaskResult[]),
          refetchInterval: 2500,
        });
        return useDuringAnswers({
          taskResults: query.data ?? [],
          activeTaskResultId: query.data ? "tr1" : null,
          refresh: async () => {
            await query.refetch({ throwOnError: true });
          },
        });
      };
      const { result } = renderHook(hostHook, {
        wrapper: ({ children }: { children: React.ReactNode }) => (
          <QueryClientProvider client={client}>{children}</QueryClientProvider>
        ),
      });
      await act(() => vi.advanceTimersByTimeAsync(10000));
      expect(loadLocalTask("tr1")?.answers).toEqual({});
      expect(result.current.values.q1.text).toBe("1");
      expect(result.current.hasUnsent).toBe(false);
      expect(reads).toBeGreaterThan(2);
    });
  });

  describe("closed task", () => {
    it("is cleared only once everything is sent, and hasUnsent stays true until then", async () => {
      saveLocalTask("tr1", {
        resetAt: null,
        senderId: SENDER,
        lastOrder: 2,
        answers: { q1: { text: "7", notUnderstood: false, firstAt: 1, lastAt: 2, order: 2, sent: false } },
      });
      upsert.mockResolvedValue({ error: { message: "offline" } });
      const props = {
        taskResults: [tr("tr1", { completion_status: "completed" }), tr("tr2")],
        activeTaskResultId: "tr2",
      };
      const { result } = mount(props);
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(result.current.hasUnsent).toBe(true);
      expect(result.current.status).toBe("offline");
      expect(loadLocalTask("tr1")).not.toBeNull();

      upsert.mockResolvedValue(OK);
      await act(() => vi.advanceTimersByTimeAsync(5000));
      expect(loadLocalTask("tr1")).toBeNull();
      expect(result.current.hasUnsent).toBe(false);
      expect(result.current.status).toBe("saved");
    });
  });

  it("clears a task that is both reset and closed when the page opens", async () => {
    // Skipping the second step because the first did something left it stored.
    saveLocalTask("tr1", {
      resetAt: null,
      senderId: SENDER,
      lastOrder: 2,
      answers: { q1: { text: "7", notUnderstood: false, firstAt: 1, lastAt: 2, order: 2, sent: true } },
    });
    const { result } = mount({
      taskResults: [tr("tr1", { completion_status: "success", reset_at: "2026-01-01T09:59:00Z" })],
      activeTaskResultId: null,
    });
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(localStorage.getItem("avalux-steps-tr1")).toBeNull();
    expect(result.current.status).toBe("saved");
  });

  it("sends unsent rows of several tasks in one upsert", async () => {
    for (const id of ["tr1", "tr2"]) {
      saveLocalTask(id, {
        resetAt: null,
        senderId: SENDER,
        lastOrder: 2,
        answers: { q1: { text: "1", notUnderstood: false, firstAt: 1, lastAt: 2, order: 2, sent: false } },
      });
    }
    mount({ taskResults: [tr("tr1"), tr("tr2")], activeTaskResultId: "tr2" });
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(upsert).toHaveBeenCalledTimes(1);
    expect(rowsOf(0).map((r) => r.task_result_id).sort()).toEqual(["tr1", "tr2"]);
  });

  describe("a deleted question", () => {
    it("sends rows one at a time on 23503 and drops only the refused one, naming the question", async () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      saveLocalTask("tr1", {
        resetAt: null,
        senderId: SENDER,
        lastOrder: 2,
        answers: {
          gone: { text: "42", notUnderstood: false, firstAt: 1, lastAt: 2, order: 2, sent: false },
          kept: { text: "5", notUnderstood: false, firstAt: 1, lastAt: 2, order: 2, sent: false },
        },
      });
      upsert.mockImplementation(async (rows: Record<string, unknown>[]) => {
        if (rows.length > 1 || rows[0].question_id === "gone") {
          return { error: { code: "23503", message: "fk" } };
        }
        return OK;
      });
      const { result } = mount({ taskResults: [tr("tr1")], activeTaskResultId: "tr1" });
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(upsert).toHaveBeenCalledTimes(3);
      expect(loadLocalTask("tr1")?.answers.gone).toBeUndefined();
      expect(loadLocalTask("tr1")?.answers.kept.sent).toBe(true);
      expect(result.current.status).toBe("saved");
      const logged = warn.mock.calls.map((c) => c.join(" ")).join("\n");
      expect(logged).toContain("gone");
      expect(logged).not.toContain("42");
    });

    it("tells the host that a question is gone, once, and only then", async () => {
      vi.spyOn(console, "warn").mockImplementation(() => {});
      upsert.mockImplementation(async (rows: Record<string, unknown>[]) =>
        rows.some((r) => r.question_id === "gone") ? { error: { code: "23503" } } : OK,
      );
      const { result } = mount({ taskResults: [tr("tr1")], activeTaskResultId: "tr1" });
      act(() => result.current.setAnswer("kept", tap("5")));
      await act(() => vi.advanceTimersByTimeAsync(400));
      expect(onQuestionGone).not.toHaveBeenCalled();
      act(() => result.current.setAnswer("gone", tap("4")));
      await act(() => vi.advanceTimersByTimeAsync(400));
      expect(onQuestionGone).toHaveBeenCalledTimes(1);
    });

    it("treats any other failure as a normal failure and keeps everything", async () => {
      saveLocalTask("tr1", {
        resetAt: null,
        senderId: SENDER,
        lastOrder: 2,
        answers: { q1: { text: "1", notUnderstood: false, firstAt: 1, lastAt: 2, order: 2, sent: false } },
      });
      upsert.mockResolvedValue({ error: { code: "42501", message: "rls" } });
      const { result } = mount({ taskResults: [tr("tr1")], activeTaskResultId: "tr1" });
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(upsert).toHaveBeenCalledTimes(1);
      expect(result.current.status).toBe("offline");
      expect(loadLocalTask("tr1")?.answers.q1.sent).toBe(false);
    });
  });

  it("aborts a request that never settles after 15 s and treats it as a failure", async () => {
    upsert.mockReturnValueOnce(new Promise(() => {}));
    const { result } = mount({ taskResults: [tr("tr1")], activeTaskResultId: "tr1" });
    act(() => result.current.setAnswer("q1", tap("1")));
    await act(() => vi.advanceTimersByTimeAsync(400));
    expect(upsert).toHaveBeenCalledTimes(1);
    await act(() => vi.advanceTimersByTimeAsync(14000));
    expect(result.current.status).toBe("saving");
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect((abortSignal.mock.calls[0][0] as AbortSignal).aborted).toBe(true);
    expect(result.current.status).toBe("offline");
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(upsert).toHaveBeenCalledTimes(2);
    expect(result.current.status).toBe("saved");
  });

  it("does not run two requests in parallel under StrictMode", async () => {
    saveLocalTask("tr1", {
      resetAt: null,
      senderId: SENDER,
      lastOrder: 2,
      answers: { q1: { text: "1", notUnderstood: false, firstAt: 1, lastAt: 2, order: 2, sent: false } },
    });
    const hold = deferred<Reply>();
    upsert.mockReturnValueOnce(hold.promise);
    mount({ taskResults: [tr("tr1")], activeTaskResultId: "tr1" }, StrictMode);
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(upsert).toHaveBeenCalledTimes(1);
    await act(async () => hold.resolve(OK));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(upsert).toHaveBeenCalledTimes(1);
  });

  it("leaves storage alone and stops timers on unmount", async () => {
    const { result, unmount } = mount({ taskResults: [tr("tr1")], activeTaskResultId: "tr1" });
    act(() => result.current.setAnswer("q1", tap("1")));
    unmount();
    await act(() => vi.advanceTimersByTimeAsync(10000));
    expect(upsert).not.toHaveBeenCalled();
    expect(loadLocalTask("tr1")?.answers.q1.sent).toBe(false);
  });

  describe("a reload before the session has loaded", () => {
    const unsent = {
      resetAt: null,
      senderId: SENDER,
      lastOrder: 2,
      answers: { q1: { text: "7", notUnderstood: false, firstAt: 1, lastAt: 2, order: 2, sent: false } },
    };

    it("sends the stored copy of an open task once its data arrives", async () => {
      saveLocalTask("tr1", unsent);
      const { rerender } = mount({ taskResults: [], activeTaskResultId: null });
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(upsert).not.toHaveBeenCalled();
      rerender({ taskResults: [tr("tr1")], activeTaskResultId: "tr1" });
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(upsert).toHaveBeenCalledTimes(1);
    });

    it("sends the stored copy of an already closed task and then clears it", async () => {
      saveLocalTask("tr1", unsent);
      const { rerender } = mount({ taskResults: [], activeTaskResultId: null });
      rerender({ taskResults: [tr("tr1", { completion_status: "completed" })], activeTaskResultId: null });
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(upsert).toHaveBeenCalledTimes(1);
      expect(loadLocalTask("tr1")).toBeNull();
    });

    it("waits for the 5 s retry after a failure, however many polls come", async () => {
      saveLocalTask("tr1", unsent);
      upsert.mockResolvedValueOnce({ error: { message: "down" } });
      const { rerender } = mount({ taskResults: [], activeTaskResultId: null });
      rerender({ taskResults: [tr("tr1")], activeTaskResultId: "tr1" });
      await act(() => vi.advanceTimersByTimeAsync(0));
      for (let i = 0; i < 5; i++) {
        rerender({ taskResults: [tr("tr1")], activeTaskResultId: "tr1" });
        await act(() => vi.advanceTimersByTimeAsync(500));
      }
      expect(upsert).toHaveBeenCalledTimes(1);
      await act(() => vi.advanceTimersByTimeAsync(2500));
      expect(upsert).toHaveBeenCalledTimes(2);
    });
  });

  describe("an unmounted view", () => {
    it("writes nothing to storage and never runs two requests, and the newer value is stored and sent", async () => {
      const first = deferred<Reply>();
      let open = 0;
      let mostOpen = 0;
      upsert.mockImplementation(() => {
        open++;
        mostOpen = Math.max(mostOpen, open);
        const p = open === 1 ? first.promise : Promise.resolve(OK);
        return p.finally(() => open--);
      });
      const a = mount({ taskResults: [tr("tr1")], activeTaskResultId: "tr1" });
      act(() => a.result.current.setAnswer("q1", tap("1")));
      await act(() => vi.advanceTimersByTimeAsync(400));
      a.unmount();

      const b = mount({ taskResults: [tr("tr1")], activeTaskResultId: "tr1" });
      act(() => b.result.current.setAnswer("q1", tap("12")));
      await act(() => vi.advanceTimersByTimeAsync(400));
      expect(upsert).toHaveBeenCalledTimes(1);

      await act(async () => first.resolve(OK));
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(mostOpen).toBe(1);
      expect(rowsOf(1)[0]).toMatchObject({ answer_text: "12" });
      expect(loadLocalTask("tr1")?.answers.q1).toMatchObject({ text: "12", sent: true });
    });

    it("an unmounted instance does not mark its answer sent in storage", async () => {
      const first = deferred<Reply>();
      upsert.mockReturnValueOnce(first.promise);
      const a = mount({ taskResults: [tr("tr1")], activeTaskResultId: "tr1" });
      act(() => a.result.current.setAnswer("q1", tap("1")));
      await act(() => vi.advanceTimersByTimeAsync(400));
      a.unmount();
      await act(async () => first.resolve(OK));
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(loadLocalTask("tr1")?.answers.q1.sent).toBe(false);
    });
  });

  describe("order from one sender", () => {
    it("sends one sender id and an order that rises with every change", async () => {
      const { result } = mount({ taskResults: [tr("tr1")], activeTaskResultId: "tr1" });
      act(() => result.current.setAnswer("q1", tap("1")));
      await act(async () => result.current.flush());
      act(() => result.current.setAnswer("q1", tap("12")));
      act(() => result.current.setAnswer("q2", tap("5")));
      await act(async () => result.current.flush());
      const first = rowsOf(0)[0];
      const [second, third] = rowsOf(1);
      expect(first.sender_id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
      expect(second.sender_id).toBe(first.sender_id);
      expect(third.sender_id).toBe(first.sender_id);
      const orders = [first, second, third].map((r) => r.sender_order as number);
      expect(orders[1]).toBeGreaterThan(orders[0]);
      expect(orders[2]).toBeGreaterThan(orders[1]);
    });

    it("keeps real tap times when the clock steps back, and the order rising", async () => {
      const { result } = mount({ taskResults: [tr("tr1")], activeTaskResultId: "tr1" });
      act(() => result.current.setAnswer("q1", tap("1")));
      vi.setSystemTime(new Date("2026-01-01T09:00:00Z"));
      act(() => result.current.setAnswer("q2", tap("5")));
      await act(async () => result.current.flush());
      const [q1, q2] = rowsOf(0);
      expect(q2.first_answered_at).toBe("2026-01-01T09:00:00.000Z");
      expect(q2.last_changed_at).toBe("2026-01-01T09:00:00.000Z");
      expect(q2.sender_order as number).toBeGreaterThan(q1.sender_order as number);
    });

    it("agrees across two tabs of one device on which write is newer", async () => {
      // The database rule: the same sender with an order that is not higher is ignored.
      const db = new Map<string, { sender: string; order: number; text: string }>();
      upsert.mockImplementation(async (rows: Record<string, unknown>[]) => {
        for (const r of rows) {
          const key = `${r.task_result_id}/${r.question_id}`;
          const old = db.get(key);
          if (old && old.sender === r.sender_id && (r.sender_order as number) <= old.order) continue;
          db.set(key, {
            sender: r.sender_id as string,
            order: r.sender_order as number,
            text: r.answer_text as string,
          });
        }
        return OK;
      });
      const a = mount({ taskResults: [tr("tr1")], activeTaskResultId: "tr1" });
      act(() => a.result.current.setAnswer("q1", tap("1")));
      await act(async () => a.result.current.flush());
      vi.advanceTimersByTime(1000);
      const b = mount({ taskResults: [tr("tr1")], activeTaskResultId: "tr1" });
      act(() => b.result.current.setAnswer("q1", tap("2")));
      await act(async () => b.result.current.flush());
      vi.advanceTimersByTime(1000);
      act(() => a.result.current.setAnswer("q1", tap("3")));
      await act(async () => a.result.current.flush());
      expect(db.get("tr1/q1")?.text).toBe("3");
    });

    it("keeps the order rising after an entry was discarded by a reset", async () => {
      saveLocalTask("tr1", {
        resetAt: null,
        senderId: SENDER,
        lastOrder: Date.parse("2026-01-01T11:00:00Z"),
        answers: { q1: { text: "7", notUnderstood: false, firstAt: 1, lastAt: 2, order: 5, sent: true } },
      });
      const { result } = mount({
        taskResults: [tr("tr1", { reset_at: "2026-01-01T09:59:00Z" })],
        activeTaskResultId: "tr1",
      });
      act(() => result.current.setAnswer("q1", tap("3")));
      await act(async () => result.current.flush());
      expect(rowsOf(0)[0].sender_id).toBe(SENDER);
      expect(rowsOf(0)[0].sender_order).toBe(Date.parse("2026-01-01T11:00:00Z") + 1);
    });
  });

  it("stamps received_at on each request when rows are sent one at a time", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    saveLocalTask("tr1", {
      resetAt: null,
      senderId: SENDER,
      lastOrder: 2,
      answers: {
        a: { text: "1", notUnderstood: false, firstAt: 1, lastAt: 2, order: 2, sent: false },
        b: { text: "2", notUnderstood: false, firstAt: 1, lastAt: 2, order: 2, sent: false },
      },
    });
    upsert.mockImplementation(async (rows: Record<string, unknown>[]) => {
      vi.advanceTimersByTime(1000);
      return rows.length > 1 ? { error: { code: "23503" } } : OK;
    });
    mount({ taskResults: [tr("tr1")], activeTaskResultId: "tr1" });
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(upsert).toHaveBeenCalledTimes(3);
    const perCall = upsert.mock.calls.map((c) => (c[0] as { received_at: string }[])[0].received_at);
    expect(new Set(perCall).size).toBe(3);
  });
});
