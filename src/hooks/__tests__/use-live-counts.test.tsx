import { describe, it, expect, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useLiveCounts, type CountedTask } from "../use-live-counts";

const KEY = "avalux-live-actions-s1-0";
const task = (over: Partial<CountedTask> = {}): CountedTask => ({
  id: "t1",
  action_count: null,
  error_logs: [],
  hesitation_logs: [],
  ...over,
});
const err = (id: string, type: string | null = "wrong-page") => ({ id, error_type_id: type });

beforeEach(() => localStorage.clear());

describe("useLiveCounts", () => {
  it("shows what was already logged when the cockpit is opened again", () => {
    const { result } = renderHook(() =>
      useLiveCounts(
        task({ error_logs: [err("e1"), err("e2"), err("e3", "slip")], hesitation_logs: [{ id: "h1" }] }),
        KEY,
      ),
    );
    expect(result.current.errorCounts).toEqual({ "wrong-page": 2, slip: 1 });
    expect(result.current.errorTotal).toBe(3);
    expect(result.current.hesitationCount).toBe(1);
  });

  it("counts a press at once, and once only when its log comes back from the server", () => {
    const { result, rerender } = renderHook(({ t }) => useLiveCounts(t, KEY), {
      initialProps: { t: task() },
    });
    let press!: number;
    act(() => {
      press = result.current.addError("wrong-page");
    });
    expect(result.current.errorTotal).toBe(1);
    act(() => result.current.logged(press, "e1"));
    expect(result.current.errorTotal).toBe(1);
    rerender({ t: task({ error_logs: [err("e1")] }) });
    expect(result.current.errorTotal).toBe(1);
  });

  it("keeps a press whose log could not be saved", () => {
    const { result } = renderHook(() => useLiveCounts(task(), KEY));
    act(() => {
      result.current.addHesitation();
    });
    expect(result.current.hesitationCount).toBe(1);
  });

  it("an undone press stops counting before the server has removed it, and counts again if that fails", () => {
    const { result, rerender } = renderHook(({ t }) => useLiveCounts(t, KEY), {
      initialProps: { t: task({ error_logs: [err("e1")] }) },
    });
    let press!: number;
    act(() => {
      press = result.current.addError("slip");
    });
    act(() => result.current.logged(press, "e2"));
    rerender({ t: task({ error_logs: [err("e1"), err("e2", "slip")] }) });
    expect(result.current.errorTotal).toBe(2);
    act(() => result.current.undo(press));
    expect(result.current.errorCounts).toEqual({ "wrong-page": 1 });
    act(() => result.current.redo(press));
    expect(result.current.errorTotal).toBe(2);
  });

  it("a press undone before the server answered does not come back with its log", () => {
    const { result, rerender } = renderHook(({ t }) => useLiveCounts(t, KEY), {
      initialProps: { t: task() },
    });
    let hesitation!: number;
    let mistake!: number;
    act(() => {
      hesitation = result.current.addHesitation();
      mistake = result.current.addError("wrong-page");
    });
    act(() => result.current.undo(mistake));
    expect(result.current.errorTotal).toBe(0);
    expect(result.current.hesitationCount).toBe(1);
    act(() => {
      result.current.logged(hesitation, "h1");
      result.current.logged(mistake, "e1");
    });
    rerender({ t: task({ error_logs: [err("e1")], hesitation_logs: [{ id: "h1" }] }) });
    expect(result.current.errorTotal).toBe(0);
    expect(result.current.hesitationCount).toBe(1);
  });

  it("keeps the actions when the page is left and opened again", () => {
    const first = renderHook(() => useLiveCounts(task(), KEY));
    act(() => first.result.current.addAction(1));
    act(() => first.result.current.addAction(1));
    first.unmount();
    const second = renderHook(() => useLiveCounts(task(), KEY));
    expect(second.result.current.actionCount).toBe(2);
  });

  it("never counts below zero actions", () => {
    const { result } = renderHook(() => useLiveCounts(task(), KEY));
    act(() => result.current.addAction(-1));
    expect(result.current.actionCount).toBe(0);
  });

  it("going back to a finished task shows the actions saved with it", () => {
    const { result } = renderHook(() => useLiveCounts(task({ action_count: 7 }), KEY));
    expect(result.current.actionCount).toBe(7);
    act(() => result.current.addAction(1));
    expect(result.current.actionCount).toBe(8);
  });

  it("each task has its own counts", () => {
    const { result, rerender } = renderHook(({ t, k }) => useLiveCounts(t, k), {
      initialProps: { t: task(), k: KEY },
    });
    act(() => {
      result.current.addError("wrong-page");
      result.current.addAction(1);
    });
    rerender({ t: task({ id: "t2" }), k: "avalux-live-actions-s1-1" });
    expect(result.current.errorTotal).toBe(0);
    expect(result.current.actionCount).toBe(0);
  });

  it("a reset clears everything, also what the page still holds from before it", () => {
    const { result } = renderHook(() =>
      useLiveCounts(task({ action_count: 4, error_logs: [err("e1")], hesitation_logs: [{ id: "h1" }] }), KEY),
    );
    act(() => {
      result.current.addError("slip");
    });
    act(() => result.current.clear());
    expect(result.current.errorTotal).toBe(0);
    expect(result.current.hesitationCount).toBe(0);
    expect(result.current.actionCount).toBe(0);
  });

  it("forgets the kept actions once the task is saved", () => {
    const { result } = renderHook(() => useLiveCounts(task(), KEY));
    act(() => result.current.addAction(1));
    act(() => result.current.saved());
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it("tolerates a damaged stored value", () => {
    localStorage.setItem(KEY, "many");
    const { result } = renderHook(() => useLiveCounts(task({ action_count: 3 }), KEY));
    expect(result.current.actionCount).toBe(3);
  });

  it("counts an error whose type no longer exists in the total", () => {
    const { result } = renderHook(() => useLiveCounts(task({ error_logs: [err("e1", null)] }), KEY));
    expect(result.current.errorTotal).toBe(1);
  });
});
