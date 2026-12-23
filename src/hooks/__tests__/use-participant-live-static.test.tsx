import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

/**
 * A tablet often joins long before the evaluator starts, and the template can
 * be edited in between. Its copy of the fields must then be read again, or a
 * number is entered under a label that has changed since.
 */
type Reply = { data: unknown; error: unknown };
const reads = vi.hoisted(() => ({
  columns: vi.fn<(columns: string) => void>(),
  static: vi.fn<() => Promise<unknown>>(),
  live: vi.fn<() => Promise<unknown>>(),
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: () => ({
      select: (columns: string) => {
        reads.columns(columns);
        return {
          eq: () => ({ single: () => (columns.includes("template_tasks") ? reads.static() : reads.live()) }),
        };
      },
    }),
    channel: () => ({ on: () => ({ on: () => ({ subscribe: () => ({}) }) }) }),
    removeChannel: () => {},
  },
}));

import { useParticipantLiveSession } from "../use-participant-sessions";

const definitions = (status: string, label: string): Reply => ({
  error: null,
  data: {
    id: "s",
    status,
    templates: { instruments: [], template_questions: [] },
    task_results: [
      {
        id: "tr",
        template_tasks: {
          id: "t", name: "Read the meters", description: null,
          task_questions: [{ id: "q1", question_text: label, sort_order: 0, answer_timing: "during" }],
        },
      },
    ],
  },
});
const state = (status: string): Reply => ({
  error: null,
  data: {
    id: "s", status, current_task_index: 0, instrument_answers: [], interview_answers: [], sus_answers: [],
    task_results: [{ id: "tr", sort_order: 0, completion_status: null, reset_at: null, task_question_answers: [] }],
  },
});

let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={client}>{children}</QueryClientProvider>
);

beforeEach(() => {
  vi.useFakeTimers();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => {
  cleanup();
  client.clear();
  vi.useRealTimers();
  reads.columns.mockReset();
  reads.static.mockReset();
  reads.live.mockReset();
});

// React Query tells its observers on a timer of its own, hence the extra.
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms + 50));

async function join(status: string) {
  reads.static.mockResolvedValue(definitions(status, "Meter 1"));
  reads.live.mockResolvedValue(state(status));
  /** What was on screen at every render: the status and the field's label. */
  const seen: string[] = [];
  const hook = renderHook(
    () => {
      const live = useParticipantLiveSession("s");
      const task = live.data?.task_results[0].template_tasks;
      seen.push(`${live.data?.status}: ${task?.task_questions[0].question_text}`);
      return live;
    },
    { wrapper },
  );
  await pass(0);
  return { ...hook, seen, label: () => hook.result.current.data?.task_results[0].template_tasks.task_questions[0].question_text };
}

describe("the definitions a tablet read before the session started", () => {
  it("are read again when it starts, and the old ones are never shown in the running session", async () => {
    const { result, seen, label } = await join("planned");
    expect(result.current.data?.status).toBe("planned");
    let answer!: (r: Reply) => void;
    reads.static.mockReturnValue(new Promise((r) => (answer = r)));
    reads.live.mockResolvedValue(state("in_progress"));
    await pass(2500);
    expect(reads.static).toHaveBeenCalledTimes(2);
    // The last good session stays meanwhile: not a spinner, not the old fields.
    expect(result.current.isLoading).toBe(false);
    expect(result.current.data?.status).toBe("planned");
    await act(async () => answer(definitions("in_progress", "Water meter")));
    await pass(0);
    expect(result.current.data?.status).toBe("in_progress");
    expect(label()).toBe("Water meter");
    expect(seen).not.toContain("in_progress: Meter 1");
    await pass(20000);
    expect(reads.static).toHaveBeenCalledTimes(2);
  });

  it("are tried again when that read fails, so the participant is not left waiting", async () => {
    const { result, label } = await join("planned");
    reads.static.mockResolvedValueOnce({ data: null, error: new Error("down") });
    reads.static.mockResolvedValue(definitions("in_progress", "Water meter"));
    reads.live.mockResolvedValue(state("in_progress"));
    await pass(2500);
    expect(result.current.data?.status).toBe("planned");
    await pass(2500);
    expect(result.current.data?.status).toBe("in_progress");
    expect(label()).toBe("Water meter");
  });

  it("are not read again for a tablet that joined a running session", async () => {
    await join("in_progress");
    await pass(20000);
    expect(reads.live.mock.calls.length).toBeGreaterThan(5);
    expect(reads.static).toHaveBeenCalledTimes(1);
  });
});

describe("reloadDefinitions", () => {
  it("reads the fields again while the running session stays on screen", async () => {
    const { result, seen, label } = await join("in_progress");
    reads.static.mockResolvedValue(definitions("in_progress", "Water meter"));
    seen.length = 0;
    await act(async () => result.current.reloadDefinitions());
    await pass(0);
    expect(reads.static).toHaveBeenCalledTimes(2);
    expect(label()).toBe("Water meter");
    // Neither a spinner nor the waiting screen in between.
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((s) => s.startsWith("in_progress: "))).toBe(true);
  });
});

describe("the evaluator's own questionnaires", () => {
  it("the static read asks for every version of the questionnaires", async () => {
    // Without the archived ones, somebody who answered version 1 is asked version 2.
    const versions = [
      { id: "v1", archived_at: "2026-12-02T00:00:00Z", superseded_by: "v2" },
      { id: "v2", archived_at: null, superseded_by: null },
    ];
    const reply = definitions("completed", "Meter 1");
    Object.assign((reply.data as { templates: object }).templates, { custom_instruments: versions });
    reads.static.mockResolvedValue(reply);
    reads.live.mockResolvedValue(state("completed"));
    const { result } = renderHook(() => useParticipantLiveSession("s"), { wrapper });
    await pass(0);

    const asked = reads.columns.mock.calls.map(([c]) => c).filter((c) => c.includes("custom_instruments"));
    expect(asked).toHaveLength(1);
    expect(asked[0].replace(/\s+/g, "")).toMatch(/templates\([^()]*custom_instruments\(\*\)/);
    expect(result.current.data?.templates.custom_instruments).toEqual(versions);
  });
});
