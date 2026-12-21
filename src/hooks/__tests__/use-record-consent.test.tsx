import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider, QueryObserver } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { ConsentTextChangedError } from "@/lib/consent-record";
import type { TestSessionWithRelations } from "@/types";

/**
 * Recording consent on the session page says which text the evaluator was
 * shown and never a time: the database copies the study's text and stamps the
 * time with its own clock (migration 066). A time read back from the server
 * and sent again would be refused, because the server keeps microseconds.
 */
type Reply = { data: unknown; error: Record<string, unknown> | null };

const calls = vi.hoisted(() => ({
  log: [] as string[],
  updates: [] as Record<string, unknown>[],
  selects: [] as string[],
  reply: null as null | (() => { data: unknown; error: Record<string, unknown> | null }),
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: (table: string) => ({
      update: (values: Record<string, unknown>) => {
        calls.log.push(`update ${table}`);
        calls.updates.push(values);
        const chain = {
          eq: (column: string, value: unknown) => {
            calls.log.push(`  where ${column} = ${String(value)}`);
            return chain;
          },
          select: (columns: string) => {
            calls.selects.push(columns);
            return chain;
          },
          single: async (): Promise<Reply> => calls.reply!(),
        };
        return chain;
      },
    }),
  },
}));

import { useRecordConsent } from "../use-sessions";

const cleanups: (() => void)[] = [];

afterEach(() => {
  cleanups.splice(0).forEach((stop) => stop());
  cleanup();
  calls.log.length = 0;
  calls.updates.length = 0;
  calls.selects.length = 0;
  calls.reply = null;
});

const kept = {
  consent_accepted_at: "2026-05-03T10:15:30.123456+00:00",
  consent_method: "recorded_by_evaluator",
  consent_text: "You can stop at any time.\n",
  consent_text_kept: true,
};

const cached = {
  id: "s1",
  status: "completed",
  consent_accepted_at: null,
  consent_method: null,
  consent_text: null,
  consent_text_kept: false,
  templates: { id: "t1", name: "Transit tickets", consent_text: "You can stop at any time.\n" },
} as unknown as TestSessionWithRelations;

function setup() {
  const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  qc.setQueryData(["sessions", "s1"], cached);
  const invalidate = vi.spyOn(qc, "invalidateQueries");
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  return { ...renderHook(() => useRecordConsent(), { wrapper }), invalidate, client: qc };
}

describe("useRecordConsent", () => {
  it("sends the method and the text shown, exactly, and no time", async () => {
    calls.reply = () => ({ data: kept, error: null });
    const { result } = setup();
    await result.current.mutateAsync({ sessionId: "s1", shownText: "You can stop at any time.\n" });
    expect(calls.log).toEqual(["update test_sessions", "  where id = s1"]);
    expect(calls.updates[0]).toEqual({
      consent_method: "recorded_by_evaluator",
      consent_text: "You can stop at any time.\n",
    });
    expect(calls.updates[0]).not.toHaveProperty("consent_accepted_at");
  });

  it("sends an empty text when the study has none", async () => {
    calls.reply = () => ({
      data: { ...kept, consent_text: null },
      error: null,
    });
    const { result } = setup();
    await result.current.mutateAsync({ sessionId: "s1", shownText: "" });
    expect(calls.updates[0]).toEqual({ consent_method: "recorded_by_evaluator", consent_text: "" });
  });

  it("reads back the four consent columns", async () => {
    calls.reply = () => ({ data: kept, error: null });
    const { result } = setup();
    await result.current.mutateAsync({ sessionId: "s1", shownText: "You can stop at any time.\n" });
    const columns = calls.selects[0].split(",").map((c) => c.trim()).sort();
    expect(columns).toEqual(
      ["consent_accepted_at", "consent_method", "consent_text", "consent_text_kept"].sort(),
    );
  });

  it("puts the row the database returned into the cached session", async () => {
    calls.reply = () => ({ data: kept, error: null });
    const { result, client } = setup();
    const row = await result.current.mutateAsync({ sessionId: "s1", shownText: "You can stop at any time.\n" });
    expect(row).toEqual(kept);
    const s = client.getQueryData<TestSessionWithRelations>(["sessions", "s1"]);
    expect(s).toMatchObject({ ...kept, id: "s1", status: "completed" });
    expect(s?.templates.name).toBe("Transit tickets");
  });

  it("keeps the first time when consent was already recorded, from a second press or tab", async () => {
    // The database treats an identical second record as a no-op and returns
    // the row as it was. That earlier time is what the page then shows.
    const first = { ...kept, consent_accepted_at: "2026-05-03T09:00:00.000001+00:00" };
    calls.reply = () => ({ data: first, error: null });
    const { result, client } = setup();
    await result.current.mutateAsync({ sessionId: "s1", shownText: "You can stop at any time.\n" });
    expect(calls.updates[0]).not.toHaveProperty("consent_accepted_at");
    expect(
      client.getQueryData<TestSessionWithRelations>(["sessions", "s1"])?.consent_accepted_at,
    ).toBe("2026-05-03T09:00:00.000001+00:00");
  });

  it("reads the session lists again after recording", async () => {
    calls.reply = () => ({ data: kept, error: null });
    const { result, invalidate } = setup();
    await result.current.mutateAsync({ sessionId: "s1", shownText: "You can stop at any time.\n" });
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ["sessions"] }));
  });

  it("rejects with ConsentTextChangedError when the study's text changed", async () => {
    calls.reply = () => ({
      data: null,
      error: { message: "consent text changed since it was shown", details: "consent_text_changed" },
    });
    const { result, client } = setup();
    await expect(
      result.current.mutateAsync({ sessionId: "s1", shownText: "You can stop at any time.\n" }),
    ).rejects.toBeInstanceOf(ConsentTextChangedError);
    // Nothing was kept, so the cached session still has no consent.
    expect(
      client.getQueryData<TestSessionWithRelations>(["sessions", "s1"])?.consent_accepted_at,
    ).toBeNull();
  });

  it("reads the session again after a refusal, before the caller hears of it", async () => {
    calls.reply = () => ({
      data: null,
      error: { message: "consent text changed since it was shown", details: "consent_text_changed" },
    });
    const { result, invalidate } = setup();
    await expect(
      result.current.mutateAsync({ sessionId: "s1", shownText: "Old text" }),
    ).rejects.toBeInstanceOf(ConsentTextChangedError);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["sessions", "s1"] });
  });

  it("passes any other error through as it is", async () => {
    const error = { message: "a recorded consent cannot be changed", code: "42501" };
    calls.reply = () => ({ data: null, error });
    const { result, invalidate } = setup();
    const failure = await result.current
      .mutateAsync({ sessionId: "s1", shownText: "You can stop at any time.\n" })
      .catch((e: unknown) => e);
    expect(failure).toBe(error);
    expect(failure).not.toBeInstanceOf(ConsentTextChangedError);
    // Another tab may have recorded it first, so the page reads it again.
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["sessions", "s1"] });
  });

  describe("with the session open on the page", () => {
    /** The session page holds ["sessions", "s1"]; its second read waits until finish() is called. */
    async function openSession(client: QueryClient) {
      let finish: ((s: TestSessionWithRelations) => void) | null = null;
      const read = vi.fn(() =>
        read.mock.calls.length === 1
          ? Promise.resolve(cached)
          : new Promise<TestSessionWithRelations>((done) => (finish = done)),
      );
      const observer = new QueryObserver(client, { queryKey: ["sessions", "s1"], queryFn: read, retry: false });
      cleanups.push(observer.subscribe(() => {}));
      await waitFor(() => expect(read).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(observer.getCurrentResult().isFetching).toBe(false));
      return { finish: () => finish, read };
    }

    it("says the study's text changed only once the session has been read again", async () => {
      calls.reply = () => ({
        data: null,
        error: { message: "consent text changed since it was shown", details: "consent_text_changed" },
      });
      const { result, client } = setup();
      const open = await openSession(client);
      const failed = vi.fn();
      void result.current.mutateAsync({ sessionId: "s1", shownText: "Old text" }).catch(failed);
      await waitFor(() => expect(open.finish()).not.toBeNull());
      await new Promise((r) => setTimeout(r, 20));
      expect(failed).not.toHaveBeenCalled();
      open.finish()!(cached);
      await waitFor(() => expect(failed).toHaveBeenCalled());
      expect(failed.mock.calls[0][0]).toBeInstanceOf(ConsentTextChangedError);
    });

    it("reports any other failure at once, without waiting for the session to be read again", async () => {
      // On a dropped connection the read would wait for the line to come back,
      // and the button would stay disabled with nothing said.
      const error = { message: "Failed to fetch" };
      calls.reply = () => ({ data: null, error });
      const { result, client } = setup();
      const open = await openSession(client);
      const failed = vi.fn();
      void result.current.mutateAsync({ sessionId: "s1", shownText: "Old text" }).catch(failed);
      await waitFor(() => expect(failed).toHaveBeenCalledWith(error));
      expect(open.read).toHaveBeenCalledTimes(2);
      open.finish()?.(cached);
    });
  });
});
