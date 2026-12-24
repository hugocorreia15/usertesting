import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider, onlineManager } from "@tanstack/react-query";
import type { ComponentType, ReactNode } from "react";

/**
 * The edit page with its real session hook, against a small server.
 *
 * Only its number fields follow what is stored. Every other field copies the
 * stored value when it appears and compares with the current one when it is left.
 * So whatever is read again while the page is open must not bring such a field a
 * newer answer: being looked at would then write the old one over it.
 */
type Row = Record<string, unknown>;
const server = vi.hoisted(() => ({
  session: null as unknown as Row & { task_results: (Row & { task_question_answers: Row[] })[]; interview_answers: Row[] },
  reads: 0,
  answerReads: 0,
  writes: [] as unknown[],
  /** Questionnaire answers sent, one list for each request. */
  inserts: [] as Row[][],
  insertError: null as { code?: string; message: string } | null,
  failRead: false,
  failWrite: false,
  /** Holds back the answer to a request of this kind, already taken from the server. */
  hold: { session: null as Promise<void> | null, answers: null as Promise<void> | null, insert: null as Promise<void> | null },
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: (table: string) => ({
      select: () =>
        table === "test_sessions"
          ? {
              eq: () => ({
                single: async () => {
                  server.reads++;
                  const data = structuredClone(server.session);
                  const fail = server.failRead;
                  await server.hold.session;
                  return fail ? { data: null, error: new Error("down") } : { data, error: null };
                },
              }),
            }
          : {
              in: async (_column: string, ids: unknown[]) => {
                server.answerReads++;
                const data = structuredClone(
                  server.session.task_results.filter((t) => ids.includes(t.id)).flatMap((t) => t.task_question_answers),
                );
                await server.hold.answers;
                return { data, error: null };
              },
            },
      upsert: async (row: Row) => {
        if (server.failWrite) return { error: new Error("down") };
        server.writes.push(row.answer_text);
        store(row.question_id as string, row);
        return { error: null };
      },
      insert: async (rows: Row[]) => {
        server.inserts.push(rows);
        await server.hold.insert;
        return { error: server.insertError };
      },
      update: (row: Row) => ({
        eq: () => {
          const write = async () => {
            if (server.failWrite) return { data: null, error: new Error("down") };
            if (table === "task_results") {
              const [task] = server.session.task_results;
              return { data: Object.assign(task, row), error: null };
            }
            server.writes.push(row.answer_text);
            Object.assign(server.session.interview_answers[0], row);
            return { data: null, error: null };
          };
          return { select: () => ({ single: write }), then: (done: (r: unknown) => unknown) => write().then(done) };
        },
      }),
    }),
  },
}));
/** Whether the page would ask before it is left. */
const leaving = vi.hoisted(() => ({ unsaved: (): boolean => false }));
vi.mock("@tanstack/react-router", () => ({
  useBlocker: (options: { enableBeforeUnload: () => boolean }) => {
    leaving.unsaved = options.enableBeforeUnload;
    return { status: "idle" };
  },
  createFileRoute: () => (options: object) => ({ options, useParams: () => ({ sessionId: "s" }) }),
}));
vi.mock("@/components/layout/page-wrapper", () => ({
  PageWrapper: ({ children }: { children: ReactNode }) => <main>{children}</main>,
}));
vi.mock("@/components/live/media-capture", () => ({ MediaCapture: () => null }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { toast } from "sonner";
import { useOpenSession } from "@/hooks/use-sessions";
import { Route } from "@/routes/sessions/$sessionId/edit";
import { answersTo, confidence, earlierConfidence } from "./own-questionnaire";

const Page = (Route as unknown as { options: { component: ComponentType } }).options.component;

/** An answer as the server has it, new, changed or (null) removed by a reset. */
function store(question_id: string, over: Row | null) {
  const tr = server.session.task_results[0];
  const old = tr.task_question_answers.find((a) => a.question_id === question_id);
  tr.task_question_answers = tr.task_question_answers.filter((a) => a !== old);
  if (over) tr.task_question_answers.push({ id: `a-${question_id}`, task_result_id: "tr1", question_id, ...old, ...over });
}
const number = (value: number) => ({ answer_text: String(value), number_value: value, not_understood: false, received_at: `t${value}` });

const question = (id: string, question_type: string, answer_timing: string) => ({
  id, question_type, question_text: id, sort_order: 0, answer_timing, options: null,
});
const makeSession = () => ({
  id: "s", user_id: "u", join_code: "abc" as string | null,
  templates: { name: "Meters example" },
  participants: { name: "P1" },
  interview_answers: [{ id: "i1", answer_text: null }],
  sus_answers: [],
  task_results: [
    {
      id: "tr1", session_id: "s", sort_order: 0, completion_status: "success", during_question_ids: null,
      template_tasks: {
        name: "Read the meters",
        task_questions: [question("Meter 1", "number", "during"), question("Meter 2", "number", "during"), question("open", "open", "after")],
      },
      task_question_answers: [] as Row[],
    },
  ],
});
/** The same session in a study that does not use numbers during a task. */
const withoutNumbers = () => {
  const s = makeSession();
  s.task_results[0].template_tasks.task_questions.splice(0, 2);
  return s;
};

let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={client}>{children}</QueryClientProvider>
);
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const expand = () => fireEvent.click(screen.getByText(/Read the meters/));
const open = async () => {
  const page = render(<Page />, { wrapper });
  await pass(50);
  expand();
  return page;
};
/** The session as another page left it in the cache a few seconds ago. */
const keep = async () => {
  client.setQueryData(["sessions", "s"], structuredClone(server.session));
  await pass(5_000);
};
const loading = () => screen.queryByText("Loading...") !== null;
const area = (n: number) => screen.getAllByRole("textbox").filter((e) => e.tagName === "TEXTAREA")[n] as HTMLTextAreaElement;
const openText = () => area(1);
const interview = () => area(2);
const meter = (n: number) =>
  screen.getAllByRole("textbox").filter((e) => e.tagName === "INPUT")[n - 1] as HTMLInputElement;
const type = (el: Element, value: string) => fireEvent.change(el, { target: { value } });
const lookAt = async (el: Element) => {
  fireEvent.focus(el);
  fireEvent.blur(el);
  await pass(50);
};
const leave = async (el: Element) => {
  fireEvent.blur(el);
  await pass(50);
};
const held = () => {
  let release!: () => void;
  return { promise: new Promise<void>((resolve) => (release = resolve)), release: () => release() };
};

beforeEach(() => {
  vi.useFakeTimers();
  onlineManager.setOnline(true);
  client = new QueryClient({ defaultOptions: { queries: { staleTime: 60_000, retry: false } } });
  Object.assign(server, {
    session: makeSession(), reads: 0, answerReads: 0, writes: [], failRead: false, failWrite: false,
    inserts: [], insertError: null,
    hold: { session: null, answers: null, insert: null },
  });
});
afterEach(() => {
  cleanup();
  client.clear();
  onlineManager.setOnline(true);
  vi.useRealTimers();
});

describe("opening the edit page", () => {
  it.each([
    ["without during-task questions", withoutNumbers()],
    ["without a join code", { ...makeSession(), join_code: null }],
  ])("reads a kept session %s no more than any other page", async (_name, session) => {
    server.session = session as never;
    await keep();
    render(<Page />, { wrapper });
    expect(loading()).toBe(false);
    await pass(40_000);
    expect(server.reads).toBe(0);
    expect(server.answerReads).toBe(0);
  });

  it("waits for what is stored now, so that looking at a field writes nothing", async () => {
    store("open", { answer_text: "Old" });
    await keep();
    store("open", { answer_text: "It was fine" });
    server.session.interview_answers[0].answer_text = "Nothing to add";
    render(<Page />, { wrapper });
    expect(loading()).toBe(true);
    await pass(50);
    expect(server.reads).toBe(1);
    expand();
    expect(openText().value).toBe("It was fine");
    expect(interview().value).toBe("Nothing to add");
    await lookAt(openText());
    await lookAt(interview());
    expect(server.writes).toEqual([]);
  });

  it("shows the kept session when that read fails", async () => {
    store("open", { answer_text: "Old" });
    await keep();
    server.failRead = true;
    render(<Page />, { wrapper });
    await pass(50);
    expect(loading()).toBe(false);
    expand();
    expect(openText().value).toBe("Old");
  });

  it("shows the kept session at once without a connection, and stays when it returns", async () => {
    await keep();
    onlineManager.setOnline(false);
    render(<Page />, { wrapper });
    expect(loading()).toBe(false);
    expand();
    type(openText(), "Half a sent");
    store("open", { answer_text: "It was fine" });
    await act(async () => onlineManager.setOnline(true));
    expect(loading()).toBe(false);
    await pass(50);
    expect(openText().value).toBe("Half a sent");
    // No read that the fields beside it do not expect.
    expect(server.reads).toBe(0);
  });

  it("does not go back to Loading when a later read starts", async () => {
    await keep();
    onlineManager.setOnline(false);
    render(<Page />, { wrapper });
    expand();
    type(openText(), "Half a sent");
    onlineManager.setOnline(true);
    const slow = held();
    server.hold.session = slow.promise;
    act(() => void client.invalidateQueries({ queryKey: ["sessions", "s"] }));
    await pass(50);
    expect(loading()).toBe(false);
    expect(openText().value).toBe("Half a sent");
    slow.release();
  });
});

describe("an answer that arrives while the edit page is open", () => {
  it.each([
    ["an end-of-task answer", openText, () => store("open", { answer_text: "It was fine", received_at: "t1" })],
    ["an interview answer", interview, () => void (server.session.interview_answers[0].answer_text = "Nothing to add")],
  ])("%s is not overwritten by looking at its field, also when a number arrives with it", async (_name, field, arrive) => {
    await open();
    arrive();
    await pass(11_000);
    await lookAt(field());
    expect(server.writes).toEqual([]);
    store("Meter 1", number(7));
    await pass(11_000);
    expect(meter(1).value).toBe("7");
    await lookAt(field());
    expect(server.writes).toEqual([]);
  });

  it("a number shows in its untouched field, changes there, and goes blank after a reset, without reading the session", async () => {
    await open();
    expect(server.reads).toBe(1);
    store("Meter 2", number(7));
    await pass(11_000);
    expect(meter(2).value).toBe("7");
    store("Meter 2", number(8));
    await pass(10_000);
    expect(meter(2).value).toBe("8");
    expect(meter(1).value).toBe("");
    store("Meter 2", null);
    await pass(10_000);
    expect(meter(2).value).toBe("");
    await lookAt(meter(2));
    expect(server.writes).toEqual([]);
    expect(server.reads).toBe(1);
  });

  it("an end-of-task answer alone starts no repeated requests", async () => {
    await open();
    await pass(30_000);
    const before = server.answerReads;
    store("open", { answer_text: "It was fine", received_at: "t1" });
    await pass(60_000);
    expect(server.answerReads - before).toBe(6); // one every 10 s, as before it
    expect(server.reads).toBe(1);
  });

  it("a number typed and deleted around an arrival stays the participant's", async () => {
    await open();
    type(meter(1), "4");
    store("Meter 1", number(7));
    await pass(11_000);
    expect(meter(1).value).toBe("4");
    type(meter(1), "");
    await leave(meter(1));
    expect(server.writes).toEqual([]);
    expect(meter(1).value).toBe("7");
  });

  it("an answer to the small query that is older than the session does not bring back an old number", async () => {
    store("Meter 1", number(2));
    await open();
    const slow = held();
    server.hold.answers = slow.promise;
    await pass(10_000); // asked, and answered with 2, but still on its way
    server.hold.answers = null;
    type(meter(1), "4");
    await leave(meter(1)); // saved, and the session read again
    expect(server.reads).toBe(2);
    slow.release();
    await pass(50);
    expect(meter(1).value).toBe("4");
    expand();
    expand(); // the field appears anew, from what the page holds
    expect(meter(1).value).toBe("4");
    await pass(20_000);
    expect(meter(1).value).toBe("4");
    expect(server.writes).toEqual(["4"]);
  });

  it("leaves the kept session alone, so the session page reads all of it", async () => {
    const page = await open();
    store("Meter 1", number(7));
    await pass(11_000);
    expect(meter(1).value).toBe("7");
    page.unmount();
    const before = server.reads;
    const { result } = renderHook(() => useOpenSession("s"), { wrapper });
    await pass(50);
    expect(server.reads).toBe(before + 1);
    store("open", { answer_text: "It was fine", received_at: "t1" });
    await pass(11_000);
    expect(server.reads).toBe(before + 2);
    expect(result.current.data?.task_results[0].task_question_answers.map((a) => a.answer_text)).toEqual(["7", "It was fine"]);
  });
});

describe("the fields that are not numbers", () => {
  it("send every edit at once, whether or not the session has been read again", async () => {
    server.session = withoutNumbers() as never;
    await open();
    const slow = held();
    server.hold.session = slow.promise;
    type(openText(), "1");
    await leave(openText());
    type(openText(), "2");
    await leave(openText());
    expand();
    expand();
    type(openText(), "3");
    await leave(openText());
    expect(server.writes).toEqual(["1", "2", "3"]);
    slow.release();
    await pass(50);
    expect(server.session.task_results[0].task_question_answers[0].answer_text).toBe("3");
  });
});

describe("leaving the edit page", () => {
  const notes = () => area(0);

  it("asks nothing when nothing was changed, nor after looking at a field", async () => {
    await open();
    await lookAt(openText());
    await lookAt(meter(1));
    expect(leaving.unsaved()).toBe(false);
  });

  it.each([
    ["an end-of-task answer", openText],
    ["an interview answer", interview],
    ["a number", () => meter(1)],
  ])("asks while %s is typed, not once it is saved, and again when its save fails", async (_name, field) => {
    await open();
    type(field(), "4");
    expect(leaving.unsaved()).toBe(true);
    await leave(field());
    expect(leaving.unsaved()).toBe(false);
    server.failWrite = true;
    type(field(), "5");
    await leave(field());
    expect(leaving.unsaved()).toBe(true);
    expect(field().value).toBe("5");
    server.failWrite = false;
    await leave(field());
    expect(leaving.unsaved()).toBe(false);
  });

  it.each([
    ["an answer whose save failed", openText, "Got lost", true],
    ["a number that cannot be read", () => meter(1), "about four", false],
  ])("folding the task keeps %s, and still asks", async (_name, field, text, fails) => {
    await open();
    server.failWrite = fails;
    type(field(), text);
    await leave(field());
    expand();
    expect(leaving.unsaved()).toBe(true);
    expand();
    expect(field().value).toBe(text);
  });

  it("a choice whose save fails goes back to what is stored, and is told", async () => {
    server.session.task_results[0].template_tasks = {
      name: "Read the meters",
      task_questions: [{ ...question("easy", "single_choice", "after"), options: ["Yes", "No"] }],
    };
    store("easy", { selected_options: ["Yes"] });
    await open();
    const radio = (name: string) => screen.getByRole("radio", { name });
    server.failWrite = true;
    vi.mocked(toast.error).mockClear();
    fireEvent.click(radio("No"));
    await pass(50);
    expect(radio("Yes").getAttribute("aria-checked")).toBe("true");
    expect(toast.error).toHaveBeenCalledTimes(1);
    server.failWrite = false;
    fireEvent.click(radio("No"));
    await pass(50);
    expect(radio("No").getAttribute("aria-checked")).toBe("true");
  });

  it("a choice the participant made while the task was folded is shown, and kept by the next one", async () => {
    server.session.task_results[0].template_tasks = {
      name: "Read the meters",
      task_questions: [{ ...question("used", "multiple_choice", "after"), options: ["Map", "List"] }],
    };
    await open();
    expand();
    store("used", { selected_options: ["Map"] });
    act(() => void client.invalidateQueries({ queryKey: ["sessions", "s"] }));
    await pass(50);
    expand();
    expect(screen.getByRole("checkbox", { name: "Map" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(screen.getByRole("checkbox", { name: "List" }));
    await pass(50);
    expect(server.session.task_results[0].task_question_answers[0].selected_options).toEqual(["Map", "List"]);
  });

  it("an interview answer written without a connection says that it was not saved, and asks", async () => {
    await open();
    vi.mocked(toast.error).mockClear();
    onlineManager.setOnline(false);
    server.failWrite = true;
    type(interview(), "Nothing to add");
    await leave(interview());
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(leaving.unsaved()).toBe(true);
  });

  it("asks for a number that cannot be read", async () => {
    await open();
    type(meter(1), "about four");
    await leave(meter(1));
    expect(leaving.unsaved()).toBe(true);
  });

  it("asks for a task until Save Task has worked, also with the task folded", async () => {
    await open();
    type(notes(), "Got lost");
    await leave(notes());
    expand();
    expect(leaving.unsaved()).toBe(true);
    expand();
    server.failWrite = true;
    fireEvent.click(screen.getByRole("button", { name: "Save Task" }));
    await pass(50);
    expect(leaving.unsaved()).toBe(true);
    server.failWrite = false;
    fireEvent.click(screen.getByRole("button", { name: "Save Task" }));
    await pass(50);
    expect(leaving.unsaved()).toBe(false);
  });
});

describe("the questionnaires the evaluator wrote", () => {
  /** A session of a study with these versions, and what it answered. */
  const give = (custom_instruments: Row[], instrument_answers: unknown[] = [], join_code: string | null = null) => {
    server.session = {
      ...withoutNumbers(), join_code, instrument_answers,
      templates: { name: "Ticket app", instruments: [], custom_instruments },
    } as never;
  };
  const rows = (...versions: unknown[]) => versions as Row[];
  const show = async () => {
    render(<Page />, { wrapper });
    await pass(50);
  };
  const name = () => screen.queryByRole("heading", { name: confidence.name });
  const rate = (scores: number[]) =>
    scores.forEach((score, i) => fireEvent.click(screen.getAllByRole("button", { name: `Rating ${score} of 5` })[i]));
  const submit = async () => {
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    await pass(50);
  };
  const reread = async () => {
    act(() => void client.invalidateQueries({ queryKey: ["sessions", "s"] }));
    await pass(50);
  };
  beforeEach(() => {
    vi.mocked(toast.error).mockClear();
    vi.mocked(toast.success).mockClear();
  });

  it("offers an own questionnaire without answers, by name, and sends its revision", async () => {
    give(rows(confidence, earlierConfidence), [], "abc");
    await show();
    // The participant can still answer, so filling it in is a choice.
    expect(name()).toBeNull();
    expect(screen.getByText(confidence.name).closest("p")!.textContent).toBe(
      "Confidence with the ticket app has no answers yet. The participant can still give them on their own screen.",
    );
    fireEvent.click(screen.getByRole("button", { name: "Enter them here instead" }));
    expect(name()).toBeTruthy();
    expect(leaving.unsaved()).toBe(false);
    rate([5, 1, 4, 2]);
    expect(leaving.unsaved()).toBe(true);
    await submit();
    expect(leaving.unsaved()).toBe(false);
    expect(server.inserts).toEqual([
      [5, 1, 4, 2].map((score, i) => ({
        session_id: "s", instrument: "custom:c2", custom_instrument_id: "c2", custom_revision: 48213,
        item_number: i + 1, score,
      })),
    ]);
    expect(toast.success).toHaveBeenCalledWith("Answers saved");
  });

  it("does not offer a new version to a session that answered the earlier one", async () => {
    give(rows(confidence, earlierConfidence), answersTo(earlierConfidence, [4, 2, 4, 3]));
    await show();
    expect(screen.getByText("SUS Questionnaire")).toBeTruthy();
    expect(screen.queryByText(confidence.name)).toBeNull();
  });

  it("offers nothing for a questionnaire taken out of the template", async () => {
    give(rows({ ...earlierConfidence, superseded_by: null }));
    await show();
    expect(screen.queryByText(confidence.name)).toBeNull();
  });

  it.each([
    ["changed", { code: "P0001", message: "questionnaire changed" }, "Not saved. This questionnaire was changed while you had it open. Enter the answers again."],
    ["removed", { code: "P0001", message: "questionnaire removed" }, "Not saved. This questionnaire was removed from the template, so it takes no more answers."],
    ["answered meanwhile", { code: "23505", message: "duplicate key" }, "Not saved. Reload the page: the participant may have answered meanwhile."],
    ["not reached", { message: "Failed to fetch" }, "Not saved. Reload the page: the participant may have answered meanwhile."],
  ])("says why the answers were not saved: %s", async (_name, error, message) => {
    give(rows(confidence));
    await show();
    rate([5, 1, 4, 2]);
    server.insertError = error;
    await submit();
    expect(toast.error).toHaveBeenCalledWith(message);
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("says of UEQ-S what it always said, whatever the reason", async () => {
    give([]);
    server.session.templates = { name: "Ticket app", instruments: ["ueq_s"] };
    await show();
    screen.getAllByRole("button", { name: "Rating 4 of 7" }).forEach((b) => fireEvent.click(b));
    server.insertError = { code: "23503", message: "violates foreign key constraint" };
    await submit();
    expect(server.inserts[0][0]).toEqual({ session_id: "s", instrument: "ueq_s", item_number: 1, score: 4 });
    expect(toast.error).toHaveBeenCalledWith("Not saved. Reload the page: the participant may have answered meanwhile.");
  });

  const reworded = {
    ...confidence, revision: 5,
    items: confidence.items.map((i) => (i.number === 1 ? { ...i, text: "I found my ticket at once." } : i)),
  };
  const replaced = [
    { ...confidence, archived_at: "2026-02-01T00:00:00Z", superseded_by: "c3" },
    { ...reworded, id: "c3" },
  ];
  it.each([
    ["reworded", [reworded]],
    ["replaced by a new version", replaced],
  ])("never sends answers under words read after them: %s", async (_name, after) => {
    give(rows(confidence), [], "abc");
    await show();
    fireEvent.click(screen.getByRole("button", { name: "Enter them here instead" }));
    rate([5, 1, 4, 2]);
    server.session.templates = { name: "Ticket app", instruments: [], custom_instruments: after };
    await reread();
    expect(screen.getByText("I found my ticket at once.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Submit" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole("alert").textContent).toBe(
      "This questionnaire was changed while you had it open. Enter the answers again.",
    );
    rate([5]);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows the new wording by itself when the database refuses the old one", async () => {
    give(rows(confidence));
    await show();
    rate([5, 1, 4, 2]);
    server.insertError = { code: "P0001", message: "questionnaire changed" };
    server.session.templates = { name: "Ticket app", instruments: [], custom_instruments: [reworded] };
    await submit();
    expect(screen.getByText("I found my ticket at once.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Submit" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("asks NASA-TLX before UEQ-S whatever the template's order, and own ones after them in theirs", async () => {
    give(rows({ ...confidence, id: "c9", name: "Second", sort_order: 1 }, { ...confidence, name: "First" }));
    server.session.templates = { ...(server.session.templates as Row), instruments: ["ueq_s", "nasa_tlx"] };
    await show();
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual([
      "NASA-TLX (Raw)", "UEQ-S", "First", "Second",
    ]);
  });

  const REMOVED = "This questionnaire was removed from the template. The answers you chose were not saved.";
  const ANSWERED = "The participant has answered this questionnaire. The answers you chose here were not saved.";
  const now = (custom_instruments: Row[], instrument_answers: unknown[] = [], instruments: string[] = []) => {
    server.session.templates = { name: "Ticket app", instruments, custom_instruments };
    server.session.instrument_answers = instrument_answers;
  };
  const ueqRows = (score: number) =>
    Array.from({ length: 8 }, (_, i) => ({ id: `u${i}`, instrument: "ueq_s", item_number: i + 1, score }));

  it.each([
    ["a deleted draft", () => now([]), REMOVED],
    ["archived, with no successor", () => now(rows({ ...confidence, archived_at: "2026-02-01T00:00:00Z" })), REMOVED],
    ["answered meanwhile", () => now(rows(confidence), answersTo(confidence, [3, 3, 3, 3])), ANSWERED],
    ["replaced, and the new version answered", () => now(rows(...replaced), answersTo({ id: "c3", revision: 5 }, [3, 3, 3, 3])), ANSWERED],
    ["answered, then archived", () => now(rows({ ...confidence, archived_at: "2026-02-01T00:00:00Z" }), answersTo(confidence, [3, 3, 3, 3])), ANSWERED],
  ])("says that chosen answers were lost: %s", async (_name, change, line) => {
    give(rows(confidence));
    await show();
    rate([5, 1]);
    change();
    await reread();
    expect(screen.queryByRole("button", { name: "Submit" })).toBeNull();
    expect(within(screen.getByRole("alert")).getByText(line)).toBeTruthy();
    expect(within(screen.getByRole("alert")).getByText(confidence.name)).toBeTruthy();
  });

  it("says so for UEQ-S when the participant answered it, in its place", async () => {
    give(rows(confidence));
    now(rows(confidence), [], ["nasa_tlx", "ueq_s"]);
    await show();
    fireEvent.click(screen.getAllByRole("button", { name: "Rating 4 of 7" })[0]);
    now(rows(confidence), ueqRows(6), ["nasa_tlx", "ueq_s"]);
    await reread();
    const alert = screen.getByRole("alert");
    expect(within(alert).getByText(ANSWERED)).toBeTruthy();
    const after = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(after(screen.getByRole("heading", { name: "NASA-TLX (Raw)" }), alert)).toBe(true);
    expect(after(alert, name()!)).toBe(true);
  });

  it("says nothing when UEQ-S is only taken out of the template", async () => {
    give([]);
    now([], [], ["ueq_s"]);
    await show();
    fireEvent.click(screen.getAllByRole("button", { name: "Rating 4 of 7" })[0]);
    now([]);
    await reread();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says nothing of a form nobody had answered anything in", async () => {
    give(rows(confidence));
    await show();
    now([]);
    await reread();
    expect(name()).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says nothing after a submit made here, also while its reply is on the way", async () => {
    give(rows(confidence));
    await show();
    rate([5, 1, 4, 2]);
    const slow = held();
    server.hold.insert = slow.promise;
    now(rows(confidence), answersTo(confidence, [5, 1, 4, 2]));
    await submit();
    rate([4]); // changed after it was sent
    await reread();
    expect(name()).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    slow.release();
    await pass(50);
    expect(toast.success).toHaveBeenCalledWith("Answers saved");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("does not blame the participant when a second press, with a changed answer, is refused", async () => {
    give(rows(confidence));
    await show();
    const slow = held();
    server.hold.session = slow.promise;
    now(rows(confidence), answersTo(confidence, [5, 5, 5, 5]));
    rate([5, 5, 5, 5]);
    await submit();
    expect(toast.success).toHaveBeenCalledWith("Answers saved");
    rate([4]); // the form is still there: the session has not been read again
    server.insertError = { code: "23505", message: "duplicate key" };
    await submit();
    expect(server.inserts).toHaveLength(2);
    slow.release();
    await pass(50);
    expect(name()).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says nothing when the answers were stored and only the reply was lost", async () => {
    give(rows(confidence));
    await show();
    rate([5, 1, 4, 2]);
    server.insertError = { message: "Failed to fetch" };
    await submit();
    now(rows(confidence), answersTo(confidence, [5, 1, 4, 2]));
    await reread();
    expect(name()).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("ends in that line when the database says the questionnaire was removed", async () => {
    give(rows(confidence));
    await show();
    rate([5, 1, 4, 2]);
    server.insertError = { code: "P0001", message: "questionnaire removed" };
    now([]);
    await submit();
    expect(within(screen.getByRole("alert")).getByText(REMOVED)).toBeTruthy();
  });

  it("keeps the answers when the session is read again and nothing changed", async () => {
    give(rows(confidence));
    await show();
    rate([5, 1, 4, 2]);
    await reread();
    expect(screen.queryByRole("alert")).toBeNull();
    await submit();
    expect(server.inserts).toHaveLength(1);
  });
});
