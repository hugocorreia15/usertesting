import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { callOllama, loadSettings, LocalModelError, pickModel, saveSettings } from "../local-model";

const signal = () => new AbortController().signal;
const permission = (state: string) =>
  vi.stubGlobal("navigator", { permissions: { query: async () => ({ state }) } });

beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe("the call to Ollama", () => {
  it("goes to this computer, without cookies, and follows no redirect", async () => {
    const fetch = vi.fn(async () => new Response("{}"));
    vi.stubGlobal("fetch", fetch);
    await callOllama(11434, "/api/chat", signal(), { a: 1 });
    expect(fetch).toHaveBeenCalledWith(
      "http://localhost:11434/api/chat",
      expect.objectContaining({ method: "POST", redirect: "error", credentials: "omit", body: '{"a":1}' }),
    );
  });

  const kindOf = (port = 1) =>
    callOllama(port, "/api/tags", signal()).then(
      () => "ok",
      (e) => (e instanceof LocalModelError ? e.kind : "other"),
    );

  it("tells a refused permission from no reply", async () => {
    vi.stubGlobal("fetch", async () => Promise.reject(new TypeError("Failed to fetch")));
    permission("denied");
    expect(await kindOf()).toBe("denied");
    permission("granted");
    expect(await kindOf()).toBe("unreachable");
    vi.stubGlobal("navigator", {});
    expect(await kindOf()).toBe("unreachable");
  });

  it("calls an error or a reply that is not JSON a failure", async () => {
    vi.stubGlobal("fetch", async () => new Response("{}", { status: 500 }));
    expect(await kindOf()).toBe("failed");
    vi.stubGlobal("fetch", async () => new Response("<html>"));
    expect(await kindOf()).toBe("failed");
  });
});

describe("the settings of this device", () => {
  it("keeps the port and the model", () => {
    expect(loadSettings()).toEqual({ port: 11434, model: null });
    saveSettings({ port: 8080, model: "m" });
    expect(loadSettings()).toEqual({ port: 8080, model: "m" });
  });

  it("does not take a host smuggled in as a port", () => {
    for (const port of ["1@example.org", 0, 70000, 1.5, null]) {
      localStorage.setItem("avalux-local-model", JSON.stringify({ port }));
      expect(loadSettings().port).toBe(11434);
    }
    localStorage.setItem("avalux-local-model", "{");
    expect(loadSettings().port).toBe(11434);
  });

  it("uses the chosen model while it is there, else the recommended one, else any", () => {
    expect(pickModel(["a", "ministral-3:8b"], "a")).toBe("a");
    expect(pickModel(["a", "ministral-3:8b"], "gone")).toBe("ministral-3:8b");
    expect(pickModel(["a"], "gone")).toBe("a");
    expect(pickModel([], "gone")).toBeNull();
  });
});
