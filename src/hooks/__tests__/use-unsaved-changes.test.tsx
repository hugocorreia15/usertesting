import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createBrowserHistory, createRootRoute, createRoute, createRouter, Link, Outlet, RouterProvider } from "@tanstack/react-router";
import { useState } from "react";
import { useSavedChoice, useSavedText } from "../use-saved-text";
import { hasUnsavedChanges, useUnsavedChanges } from "../use-unsaved-changes";

/** The real router: a blocker that is only imitated would show nothing. */
function Form() {
  const [text, setText] = useState("");
  return (
    <>
      <input aria-label="text" value={text} onChange={(e) => setText(e.target.value)} />
      {useUnsavedChanges(text !== "")}
    </>
  );
}
const root = createRootRoute({
  component: () => (
    <>
      <Link to={"/other" as never}>Other</Link>
      <Link to={"/login" as never}>Login</Link>
      <Link to={"/" as never} search={{ tab: "a" } as never}>Tab</Link>
      <Outlet />
    </>
  ),
});
const page = (path: string, component: () => React.ReactNode) => createRoute({ getParentRoute: () => root, path, component });
let router: ReturnType<typeof make>;
const make = () =>
  createRouter({
    routeTree: root.addChildren([page("/", Form), page("/other", () => <p>Other page</p>), page("/login", () => <p>Sign in</p>)]),
    // Closing the tab and the back button are the browser's own.
    history: createBrowserHistory(),
  });
const open = async (written: string) => {
  window.history.pushState({}, "", "/other");
  window.history.pushState({}, "", "/");
  router = make();
  render(<RouterProvider router={router as never} />);
  const field = await screen.findByLabelText("text");
  if (written) fireEvent.change(field, { target: { value: written } });
};
const go = async (name: string) => act(async () => void fireEvent.click(screen.getByText(name)));
const asked = () => screen.queryByText("Leave without saving?") !== null;
const at = () => router.state.location.pathname;

beforeEach(() => void vi.spyOn(window, "scrollTo").mockImplementation(() => {}));
afterEach(() => {
  cleanup();
  router?.history.destroy();
  vi.restoreAllMocks();
});

describe("useUnsavedChanges", () => {
  it("asks nothing when nothing changed", async () => {
    await open("");
    await go("Other");
    expect(await screen.findByText("Other page")).toBeTruthy();
    expect(asked()).toBe(false);
  });

  it("stays with what was written, or leaves, as the person chooses", async () => {
    await open("half");
    await go("Other");
    await waitFor(() => expect(asked()).toBe(true));
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Stay" })));
    await waitFor(() => expect(asked()).toBe(false));
    expect(at()).toBe("/");
    expect((screen.getByLabelText("text") as HTMLInputElement).value).toBe("half");

    await go("Other");
    await waitFor(() => expect(asked()).toBe(true));
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Leave without saving" })));
    expect(await screen.findByText("Other page")).toBeTruthy();
  });

  it("asks on the back button too", async () => {
    await open("half");
    await act(async () => router.history.back());
    await waitFor(() => expect(asked()).toBe(true));
    expect(at()).toBe("/");
  });

  it("does not hold a change of the page's own search, nor being sent to sign in", async () => {
    await open("half");
    await go("Tab");
    expect(asked()).toBe(false);
    await go("Login");
    expect(await screen.findByText("Sign in")).toBeTruthy();
  });

  it("tells signing out while there are changes, and no longer once the page is left", async () => {
    await open("");
    expect(hasUnsavedChanges()).toBe(false);
    fireEvent.change(screen.getByLabelText("text"), { target: { value: "half" } });
    expect(hasUnsavedChanges()).toBe(true);
    await act(async () => void router.navigate({ to: "/other", ignoreBlocker: true } as never));
    expect(hasUnsavedChanges()).toBe(false);
  });

  it("lets a save that is done go on", async () => {
    await open("half");
    await act(async () => void router.navigate({ to: "/other", ignoreBlocker: true } as never));
    expect(await screen.findByText("Other page")).toBeTruthy();
  });

  it.each([["", false], ["half", true]])("closing the tab with %j written: asked %s", async (written, held) => {
    await open(written);
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(held);
  });
});

describe("useSavedText", () => {
  const send = vi.fn();
  const failed = vi.fn();
  function Field({ stored }: { stored: string }) {
    const { text, setText, leave, unsaved } = useSavedText(stored, send, failed);
    return <input data-unsaved={unsaved} value={text} onChange={(e) => setText(e.target.value)} onBlur={leave} />;
  }
  const field = () => screen.getByRole("textbox") as HTMLInputElement;
  const write = (value: string) => fireEvent.change(field(), { target: { value } });
  const leave = () => act(async () => void fireEvent.blur(field()));
  const unsaved = () => field().dataset.unsaved === "true";
  beforeEach(() => {
    send.mockReset().mockResolvedValue(undefined);
    failed.mockReset();
  });

  it("is unsaved while typed, not once left, and is not sent twice", async () => {
    render(<Field stored="a" />);
    expect(unsaved()).toBe(false);
    write("ab");
    expect(unsaved()).toBe(true);
    await leave();
    expect(unsaved()).toBe(false);
    await leave();
    expect(send.mock.calls).toEqual([["ab"]]);
  });

  it("is unsaved again after a failed save, which is told and tried again", async () => {
    send.mockRejectedValueOnce(new Error("down"));
    render(<Field stored="a" />);
    write("ab");
    await leave();
    expect([unsaved(), failed.mock.calls.length, field().value]).toEqual([true, 1, "ab"]);
    await leave();
    expect([unsaved(), send.mock.calls.length]).toEqual([false, 2]);
  });

  it("put back while its save is on the way is sent back too", async () => {
    let arrive!: () => void;
    send.mockReturnValueOnce(new Promise<void>((resolve) => (arrive = resolve)));
    render(<Field stored="a" />);
    write("ab");
    await leave();
    write("a");
    expect(unsaved()).toBe(true);
    await leave();
    await act(async () => arrive());
    expect(send.mock.calls).toEqual([["ab"], ["a"]]);
    expect(unsaved()).toBe(false);
  });

  it("follows what is stored while untouched, and keeps what is being written", () => {
    const { rerender } = render(<Field stored="a" />);
    rerender(<Field stored="b" />);
    expect([field().value, unsaved()]).toEqual(["b", false]);
    write("mine");
    rerender(<Field stored="c" />);
    expect([field().value, unsaved()]).toEqual(["mine", true]);
  });
});

describe("useSavedChoice", () => {
  const send = vi.fn();
  const failed = vi.fn();
  function Choice() {
    const [value, choose] = useSavedChoice<string>("a", send, failed);
    return <>{["a", "b", "c"].map((v) => <button key={v} aria-pressed={v === value} onClick={() => choose(v)}>{v}</button>)}</>;
  }
  const press = (v: string) => act(async () => void fireEvent.click(screen.getByText(v)));
  const shown = () => screen.getAllByRole("button").filter((b) => b.getAttribute("aria-pressed") === "true").map((b) => b.textContent);

  it("shows the last choice that was kept, whichever of two fails", async () => {
    send.mockReset().mockResolvedValue(undefined);
    failed.mockReset();
    let refuse!: (e: Error) => void;
    send.mockReturnValueOnce(new Promise((_, reject) => (refuse = reject)));
    render(<Choice />);
    await press("b");
    await press("c");
    await act(async () => refuse(new Error("down")));
    expect([shown(), failed.mock.calls.length]).toEqual([["c"], 1]);
    send.mockRejectedValueOnce(new Error("down"));
    await press("b");
    expect([shown(), failed.mock.calls.length]).toEqual([["c"], 2]);
  });
});
