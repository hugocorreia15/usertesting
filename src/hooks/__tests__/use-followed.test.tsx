import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import { useFollowed } from "../use-followed";

afterEach(cleanup);

/** A field, what it sent, and the stored value the page can read again. */
function field(first = "") {
  const { result, rerender } = renderHook(({ stored }) => useFollowed(stored, (a, b) => a === b), { initialProps: { stored: first } });
  const send = vi.fn<(v: string) => Promise<void>>().mockResolvedValue(undefined);
  const failed = vi.fn();
  return {
    send,
    failed,
    shown: () => result.current.value,
    type: (v: string) => act(() => result.current.change(v)),
    leave: () => act(async () => void result.current.save(send)?.catch(failed)),
    read: (stored: string) => rerender({ stored }),
    sent: () => send.mock.calls.map((c) => c[0]),
  };
}

describe("useFollowed", () => {
  it("only looked at: nothing is sent, and it follows", async () => {
    const f = field("a");
    await f.leave();
    f.read("b");
    expect(f.shown()).toBe("b");
    await f.leave();
    expect(f.sent()).toEqual([]);
  });

  it("changed while another value arrived: the change is sent", async () => {
    const f = field("a");
    f.type("mine");
    f.read("b");
    expect(f.shown()).toBe("mine");
    await f.leave();
    expect(f.sent()).toEqual(["mine"]);
  });

  it("put back after an arrival: nothing is sent, and it shows the arrival", async () => {
    const f = field("a");
    f.type("mine");
    f.read("b");
    f.type("a");
    expect(f.shown()).toBe("a"); // not replaced under the hands of who is typing
    await f.leave();
    expect(f.sent()).toEqual([]);
    expect(f.shown()).toBe("b");
  });

  it("a failed save says so, keeps the value, and the next leave sends it again", async () => {
    const f = field("a");
    f.send.mockRejectedValueOnce(new Error("offline"));
    f.type("mine");
    await f.leave();
    expect(f.failed).toHaveBeenCalledTimes(1);
    f.read("b");
    expect(f.shown()).toBe("mine");
    await f.leave();
    expect(f.sent()).toEqual(["mine", "mine"]);
    expect(f.failed).toHaveBeenCalledTimes(1);
  });

  it("put back after a failed save: nothing is sent, and it shows what is stored now", async () => {
    const f = field("a");
    f.send.mockRejectedValueOnce(new Error("offline"));
    f.type("mine");
    await f.leave();
    f.read("b");
    f.type("a");
    await f.leave();
    expect(f.sent()).toEqual(["mine"]);
    expect(f.shown()).toBe("b");
  });

  it("a save that arrived although it was reported as failed is not sent again, and can be undone", async () => {
    const f = field("a");
    f.send.mockRejectedValueOnce(new Error("reply lost"));
    f.type("mine");
    await f.leave();
    f.read("mine");
    await f.leave();
    expect(f.sent()).toEqual(["mine"]);
    f.type("a");
    await f.leave();
    expect(f.sent()).toEqual(["mine", "a"]);
  });

  it("put back while a save that then fails is on its way: nothing more is sent", async () => {
    const f = field("a");
    let fail!: (e: Error) => void;
    f.send.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
    f.type("mine");
    await f.leave();
    f.type("a");
    await f.leave();
    f.read("b");
    expect(f.shown()).toBe("a");
    await act(async () => fail(new Error("offline")));
    expect(f.sent()).toEqual(["mine"]);
    expect(f.shown()).toBe("b");
  });

  it("keeps the saved value until a read shows it, then follows", async () => {
    const f = field("a");
    f.type("mine");
    await f.leave();
    await f.leave();
    expect(f.shown()).toBe("mine");
    f.read("mine");
    f.read("theirs");
    expect(f.shown()).toBe("theirs");
    expect(f.sent()).toEqual(["mine"]);
  });
});
