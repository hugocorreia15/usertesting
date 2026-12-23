import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider, onlineManager, useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";

const upsert = vi.fn();
const insert = vi.fn();

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: (table: string) => ({
      upsert: (rows: unknown, options: unknown) =>
        table === "sus_answers" ? insert(table, rows, options) : upsert(rows, options),
      insert: (rows: unknown) => insert(table, rows),
    }),
    channel: () => ({ on: () => ({ on: () => ({ subscribe: () => ({}) }) }) }),
    removeChannel: () => {},
  },
}));

import {
  useCreateParticipantSusAnswers,
  useSubmitInstrumentAnswers,
  useSubmitParticipantAnswers,
} from "../use-participant-sessions";

afterEach(() => {
  cleanup();
  upsert.mockReset();
  insert.mockReset();
  onlineManager.setOnline(true);
});

const wrapper = ({ children }: { children: ReactNode }) => {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
};

const answers = [
  { question_id: "q1", answer_text: "one" },
  { question_id: "q2", rating_value: 4 },
  { question_id: "q3", selected_options: ["a", "b"] },
  { question_id: "q4", media_url: "u/s/t/q4.webm" },
  { question_id: "q5", answer_text: "five" },
];

describe("useSubmitParticipantAnswers", () => {
  it("writes a whole task in one request, not one per question", async () => {
    // Five sequential round trips on a phone was the delay participants hit,
    // and each write also woke the realtime subscription.
    upsert.mockResolvedValue({ error: null });
    const { result } = renderHook(() => useSubmitParticipantAnswers(), {
      wrapper,
    });

    await result.current.mutateAsync({ task_result_id: "tr1", answers });

    expect(upsert).toHaveBeenCalledTimes(1);
    const [rows, options] = upsert.mock.calls[0];
    expect(rows).toHaveLength(5);
    expect(options).toEqual({ onConflict: "task_result_id,question_id" });
  });

  it("sends every column for every question, nulling what was left blank", async () => {
    upsert.mockResolvedValue({ error: null });
    const { result } = renderHook(() => useSubmitParticipantAnswers(), {
      wrapper,
    });

    await result.current.mutateAsync({ task_result_id: "tr1", answers });

    const rows = upsert.mock.calls[0][0] as Record<string, unknown>[];
    expect(rows[0]).toEqual({
      task_result_id: "tr1",
      question_id: "q1",
      answer_text: "one",
      selected_options: null,
      rating_value: null,
      media_url: null,
    });
    expect(rows[1].rating_value).toBe(4);
    expect(rows[2].selected_options).toEqual(["a", "b"]);
    expect(rows[3].media_url).toBe("u/s/t/q4.webm");
  });

  it("writes the number of a number question, and nulls it when left empty", async () => {
    upsert.mockResolvedValue({ error: null });
    const { result } = renderHook(() => useSubmitParticipantAnswers(), {
      wrapper,
    });

    await result.current.mutateAsync({
      task_result_id: "tr1",
      answers: [
        { question_id: "n1", answer_text: "1½", number_value: 1.5 },
        { question_id: "n2", answer_text: null, number_value: null },
      ],
    });

    const rows = upsert.mock.calls[0][0] as Record<string, unknown>[];
    expect(rows[0]).toMatchObject({ answer_text: "1½", number_value: 1.5 });
    expect(rows[1]).toMatchObject({ answer_text: null, number_value: null });
  });

  it("rejects when the write fails, so the caller can tell the participant", async () => {
    // The rejection used to be unhandled: the form sat there and the button
    // appeared to do nothing.
    upsert.mockResolvedValue({ error: new Error("permission denied") });
    const { result } = renderHook(() => useSubmitParticipantAnswers(), {
      wrapper,
    });

    await expect(
      result.current.mutateAsync({ task_result_id: "tr1", answers }),
    ).rejects.toThrow("permission denied");
  });

  it("retries once before giving up on a dropped request", async () => {
    upsert
      .mockResolvedValueOnce({ error: new Error("network") })
      .mockResolvedValueOnce({ error: null });
    const { result } = renderHook(() => useSubmitParticipantAnswers(), {
      wrapper,
    });

    // The hook's own retry: 1 wins over the wrapper's default, so a single
    // dropped request recovers instead of surfacing as a dead button.
    await result.current.mutateAsync({ task_result_id: "tr1", answers });

    await waitFor(() => expect(upsert).toHaveBeenCalledTimes(2));
  });
});

describe("useSubmitInstrumentAnswers", () => {
  const taps = [
    { item_number: 1, score: 4 },
    { item_number: 2, score: 2 },
  ];

  it("an own questionnaire is sent with its id and revision", async () => {
    insert.mockResolvedValue({ error: null });
    const { result } = renderHook(() => useSubmitInstrumentAnswers(), { wrapper });
    await result.current.mutateAsync({
      session_id: "s", instrument: "custom:cq-1", revision: 1734502211, answers: taps,
    });
    const own = {
      session_id: "s", instrument: "custom:cq-1", custom_instrument_id: "cq-1", custom_revision: 1734502211,
    };
    expect(insert.mock.calls).toEqual([
      ["instrument_answers", [{ ...own, item_number: 1, score: 4 }, { ...own, item_number: 2, score: 2 }]],
    ]);
  });

  it("NASA-TLX rows keep exactly four columns", async () => {
    insert.mockResolvedValue({ error: null });
    const { result } = renderHook(() => useSubmitInstrumentAnswers(), { wrapper });
    await result.current.mutateAsync({ session_id: "s", instrument: "nasa_tlx", answers: taps });
    for (const row of insert.mock.calls[0][1] as object[]) {
      expect(Object.keys(row).sort()).toEqual(["instrument", "item_number", "score", "session_id"]);
    }
  });

  it("passes the database's refusal on as it came", async () => {
    const refusal = { code: "23514", message: "questionnaire changed" };
    insert.mockResolvedValue({ error: refusal });
    const { result } = renderHook(() => useSubmitInstrumentAnswers(), { wrapper });
    await expect(
      result.current.mutateAsync({ session_id: "s", instrument: "custom:a", revision: 7, answers: taps }),
    ).rejects.toBe(refusal);
    expect(insert).toHaveBeenCalledTimes(1);
  });
});

describe("saving a closing questionnaire on a poor connection", () => {
  const send = {
    SUS: () => {
      const { mutateAsync } = useCreateParticipantSusAnswers();
      return () => mutateAsync({ session_id: "s", answers: [{ question_number: 1, score: 4 }] });
    },
    "UEQ-S": () => {
      const { mutateAsync } = useSubmitInstrumentAnswers();
      return () =>
        mutateAsync({ session_id: "s", instrument: "ueq_s", answers: [{ item_number: 1, score: 4 }] });
    },
  };
  const settled = (sent: Promise<unknown>) =>
    Promise.race([
      sent.then(() => "saved", () => "failed"),
      new Promise((r) => setTimeout(() => r("pending"), 100)),
    ]);

  it.each(Object.entries(send))("%s waits while offline and is sent once the phone is back", async (_, use) => {
    insert.mockResolvedValue({ error: null });
    const { result } = renderHook(use, { wrapper });
    onlineManager.setOnline(false);
    const sent = result.current();
    expect(await settled(sent)).toBe("pending");
    expect(insert).not.toHaveBeenCalled();
    onlineManager.setOnline(true);
    await sent;
    expect(insert).toHaveBeenCalledTimes(1);
  });

  it.each(Object.entries(send))("%s is saved without waiting for the answers to be read again", async (_, use) => {
    insert.mockResolvedValue({ error: null });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const read = vi.fn(() => new Promise<never>(() => {}));
    qc.setQueryData(["participant-live", "s"], {});
    const { result } = renderHook(
      () => {
        useQuery({ queryKey: ["participant-live", "s"], queryFn: read, staleTime: Infinity });
        return use();
      },
      { wrapper: ({ children }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider> },
    );
    expect(await settled(result.current())).toBe("saved");
    expect(read).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["SUS", useCreateParticipantSusAnswers, { session_id: "s", answers: [] }],
    ["UEQ-S", useSubmitInstrumentAnswers, { session_id: "s", instrument: "ueq_s", answers: [] }],
  ])("%s says it is waiting only while offline", async (_, use, input) => {
    insert.mockResolvedValue({ error: null });
    const { result } = renderHook(use as () => ReturnType<typeof useSubmitInstrumentAnswers>, { wrapper });
    expect(result.current.isPaused).toBe(false);
    onlineManager.setOnline(false);
    const sent = result.current.mutateAsync(input as never);
    await waitFor(() => expect(result.current.isPaused).toBe(true));
    onlineManager.setOnline(true);
    await sent;
    await waitFor(() => expect(result.current.isPaused).toBe(false));
  });
});

describe("useCreateParticipantSusAnswers", () => {
  it("adds the items that are missing and leaves those already stored", async () => {
    insert.mockResolvedValue({ error: null });
    const { result } = renderHook(() => useCreateParticipantSusAnswers(), { wrapper });
    await result.current.mutateAsync({ session_id: "s", answers: [{ question_number: 1, score: 4 }] });
    expect(insert.mock.calls).toEqual([
      [
        "sus_answers",
        [{ session_id: "s", question_number: 1, score: 4 }],
        { onConflict: "session_id,question_number", ignoreDuplicates: true },
      ],
    ]);
  });
});
