import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { CustomInstrument } from "@/types/database";

/**
 * The closing questionnaires with the real hooks, against a client that keeps
 * the rows and refuses what the database refuses (the unique keys of 003 and
 * 034, the trigger of 072).
 */
type Sus = { question_number: number; score: number };
type Answer = {
  instrument: string;
  item_number: number;
  score: number;
  custom_instrument_id?: string;
  custom_revision?: number;
};
type Reply = { error: { code: string; message: string } | null };

const db = vi.hoisted(() => ({
  status: "completed",
  sus: [] as { question_number: number; score: number }[],
  answers: [] as object[],
  templates: {} as Record<string, unknown>,
  /** Awaited before a write, and before the definitions are read. */
  writing: null as Promise<void> | null,
  reading: null as Promise<void> | null,
  /** The write works and its reply does not arrive. */
  loseReply: false,
  /** Nothing gets through. */
  down: false,
  definitionsFail: false,
  toasts: [] as string[],
}));

vi.mock("sonner", () => ({ toast: { error: (text: string) => db.toasts.push(text) } }));
vi.mock("@/lib/monitoring", () => ({ setSessionContext: () => {} }));
vi.mock("@/lib/supabase", () => {
  const unreachable: Reply = { error: { code: "", message: "TypeError: Failed to fetch" } };
  const refused = (code: string, message: string): Reply => ({ error: { code, message } });
  const write = async (store: () => Reply): Promise<Reply> => {
    if (db.writing) await db.writing;
    if (db.down) return unreachable;
    const reply = store();
    if (reply.error || !db.loseReply) return reply;
    db.loseReply = false;
    return unreachable;
  };
  const storeSus = (rows: Sus[], ignoreDuplicates: boolean): Reply => {
    const fresh = rows.filter((r) => !db.sus.some((s) => s.question_number === r.question_number));
    if (fresh.length < rows.length && !ignoreDuplicates) return refused("23505", "duplicate key");
    db.sus.push(...fresh);
    return { error: null };
  };
  const storeAnswers = (rows: Answer[]): Reply => {
    const stored = db.answers as Answer[];
    for (const r of rows.filter((r) => r.custom_instrument_id)) {
      const def = (db.templates.custom_instruments as CustomInstrument[]).find((d) => d.id === r.custom_instrument_id);
      if (!def) return refused("23514", "questionnaire removed");
      if (def.revision !== r.custom_revision) return refused("23514", "questionnaire changed");
    }
    if (rows.some((r) => stored.some((s) => s.instrument === r.instrument && s.item_number === r.item_number)))
      return refused("23505", "duplicate key");
    stored.push(...rows);
    return { error: null };
  };
  const read = async (columns: string) => {
    if (columns.includes("template_tasks")) {
      if (db.reading) await db.reading;
      if (db.definitionsFail) return { data: null, error: new Error("down") };
      return {
        error: null,
        data: structuredClone({ id: "s", status: db.status, templates: db.templates, task_results: [] }),
      };
    }
    return {
      error: null,
      data: structuredClone({
        id: "s", status: db.status, user_id: "u", join_code: "j", template_id: "t", current_task_index: 0,
        task_results: [], interview_answers: [], sus_answers: db.sus, instrument_answers: db.answers,
      }),
    };
  };
  const channel = { on: () => channel, subscribe: () => channel };
  return {
    supabase: {
      from: (table: string) => ({
        select: (columns: string) => ({ eq: () => ({ single: () => read(columns) }) }),
        insert: (rows: never[]) =>
          write(() => (table === "sus_answers" ? storeSus(rows, false) : storeAnswers(rows))),
        upsert: (rows: never[], o: { onConflict?: string; ignoreDuplicates?: boolean }) =>
          write(() => {
            if (table !== "sus_answers" || o.onConflict !== "session_id,question_number") throw new Error("not faked");
            return storeSus(rows, !!o.ignoreDuplicates);
          }),
      }),
      channel: () => channel,
      removeChannel: () => {},
    },
  };
});

import { ParticipantLiveView } from "../participant-live-view";

const UNSENT = "Some answers have not been sent yet. Keep this page open.";
const NOT_SAVED = "Could not save your answers. Please try again.";
const CHANGED = "This questionnaire was changed while you had it open. Please answer it again.";
const SUS = "System Usability Scale (SUS)";

const own = (id: string, over: Partial<CustomInstrument> = {}): CustomInstrument => ({
  id,
  template_id: "t",
  name: `Paying ${id}`,
  instructions: null,
  source: null,
  language: "en",
  scale_min: 1,
  scale_max: 5,
  low_anchor: "Not at all",
  high_anchor: "Completely",
  scoring: "mean",
  items: [1, 2].map((number) => ({
    number, text: `Item ${number}`, reversed: false, subscale: null, low_anchor: null, high_anchor: null,
  })),
  sort_order: 0,
  revision: 1734502211,
  archived_at: null,
  superseded_by: null,
  created_at: "2026-12-01T00:00:00Z",
  ...over,
});
const asks = (instruments: string[], custom_instruments: CustomInstrument[] = []) => {
  db.templates = { instruments, custom_instruments, template_questions: [] };
};

beforeEach(() => {
  vi.useFakeTimers();
  Object.assign(db, {
    status: "completed", sus: [], answers: [], writing: null, reading: null,
    loseReply: false, down: false, definitionsFail: false, toasts: [],
  });
  // jsdom has no layout, so it has no scrollIntoView either.
  Element.prototype.scrollIntoView = () => {};
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = (ms = 60) => act(() => vi.advanceTimersByTimeAsync(ms));
/** Every title that was on the screen, in turn. */
let titles: string[];
async function open() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } });
  const view = render(
    <StrictMode>
      <QueryClientProvider client={client}>
        <ParticipantLiveView sessionId="s" />
      </QueryClientProvider>
    </StrictMode>,
  );
  await pass();
  titles = [title()!];
  new MutationObserver(() => {
    const now = title();
    if (now && now !== titles[titles.length - 1]) titles.push(now);
  }).observe(view.container, { childList: true, subtree: true, characterData: true });
}
const title = () => screen.queryByRole("heading", { level: 2 })?.textContent;
const answerAll = (score: number) => {
  for (const b of screen.getAllByRole("button", { name: new RegExp(`^Rating ${score} of`) })) fireEvent.click(b);
};
const button = () => screen.getByRole("button", { name: /^Submit/ }) as HTMLButtonElement;
const submit = async () => {
  fireEvent.click(button());
  await pass();
};
const pressed = () => screen.queryAllByRole("button", { pressed: true }).length;
const gate = () => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  return { held, release };
};

describe("SUS with an item the evaluator typed", () => {
  it("while the participant answers: the other nine are stored, and the typed one stays", async () => {
    asks(["sus"]);
    await open();
    answerAll(4);
    db.sus.push({ question_number: 3, score: 1 });
    await submit();
    expect(title()).toBe("Thank You!");
    expect(db.toasts).toEqual([]);
    expect(db.sus).toHaveLength(10);
    expect(db.sus.filter((s) => s.question_number === 3)).toEqual([{ question_number: 3, score: 1 }]);
    expect(db.sus.filter((s) => s.score === 4)).toHaveLength(9);
  });

  it("before the page was opened: SUS is still asked", async () => {
    asks(["sus"]);
    db.sus.push({ question_number: 3, score: 1 });
    await open();
    expect(title()).toBe(SUS);
  });

  it("all ten typed: SUS is not asked", async () => {
    asks(["sus"]);
    db.sus = Array.from({ length: 10 }, (_, i) => ({ question_number: i + 1, score: 3 }));
    await open();
    expect(title()).toBe("Thank You!");
  });
});

it("a changed questionnaire is asked again in its new wording, and only those answers are stored", async () => {
  asks([], [own("A")]);
  await open();
  answerAll(2);
  asks([], [own("A", { revision: 1734502212, name: "Paying again" })]);
  await submit();
  expect(title()).toBe("Paying again");
  expect(pressed()).toBe(0);
  expect(new Set(db.toasts)).toEqual(new Set([CHANGED]));
  answerAll(5);
  await submit();
  expect(title()).toBe("Thank You!");
  expect((db.answers as Answer[]).map((a) => [a.custom_revision, a.score])).toEqual([[1734502212, 5], [1734502212, 5]]);
});

it.each([
  ["SUS", ["sus"], [], () => db.sus.length, 10],
  ["an own questionnaire", [], [own("A")], () => db.answers.length, 2],
])("a lost reply to %s: a second press moves on, and nothing is stored twice", async (_, instruments, custom, stored, items) => {
  asks(instruments, custom);
  await open();
  answerAll(4);
  db.loseReply = true;
  await submit();
  expect(db.toasts).toEqual([NOT_SAVED]);
  expect(pressed()).toBe(items);
  await submit();
  expect(title()).toBe("Thank You!");
  expect(db.toasts).toHaveLength(1);
  expect(stored()).toBe(items);
});

describe.each([
  ["SUS", ["sus"], []],
  ["an own questionnaire", [], [own("A")]],
])("a save of %s that takes long", (_, instruments, custom) => {
  it("says after 8 seconds that the page must stay open, and still counts when it arrives", async () => {
    asks(instruments, custom);
    await open();
    answerAll(4);
    const reply = gate();
    db.writing = reply.held;
    await submit();
    await pass(7_800);
    expect(screen.queryByText(UNSENT)).toBeNull();
    await pass(300);
    expect(screen.getByRole("status").textContent).toBe(UNSENT);
    expect(button().textContent).toBe("Submitting...");
    await pass(120_000);
    expect(db.toasts).toEqual([]);
    reply.release();
    await pass();
    expect(title()).toBe("Thank You!");
  });

  it("starts counting again at the next press", async () => {
    asks(instruments, custom);
    await open();
    answerAll(4);
    const first = gate();
    db.writing = first.held;
    await submit();
    await pass(9_000);
    db.down = true;
    first.release();
    await pass();
    expect(screen.getByRole("status").textContent).toBe("");
    db.writing = gate().held;
    await submit();
    expect(screen.getByRole("status").textContent).toBe("");
  });

  it("gives the focus back to Submit when it fails", async () => {
    asks(instruments, custom);
    await open();
    answerAll(4);
    db.down = true;
    // As a browser leaves it when it disables the button that had the focus.
    expect(document.activeElement).toBe(document.body);
    await submit();
    expect(db.toasts).toEqual([NOT_SAVED]);
    expect(document.activeElement).toBe(button());
  });
});

describe("the step does not change under answers that are on their way", () => {
  it.each([
    ["the questionnaire is archived", () => asks([], [own("A", { archived_at: "2026-12-02T00:00:00Z" })])],
    ["SUS is switched on", () => asks(["sus"], [own("A")])],
    ["an interview question is added", () => {
      asks([], [own("A")]);
      db.templates.template_questions = [{ id: "q", question_text: "What was hard?", sort_order: 0 }];
    }],
  ])("%s", async (_, change) => {
    // B is removed, and the reading that follows arrives while A is being sent.
    asks([], [own("B"), own("A", { sort_order: 1 })]);
    await open();
    answerAll(4);
    asks([], [own("A", { sort_order: 1 })]);
    const reading = gate();
    db.reading = reading.held;
    await submit();
    await pass(10_000);
    expect(title()).toBe("Paying A");
    answerAll(5);
    const reply = gate();
    db.writing = reply.held;
    await submit();
    change();
    db.reading = null;
    reading.release();
    await pass(3_000);
    expect(title()).toBe("Paying A");
    expect(pressed()).toBe(2);
    reply.release();
    await pass();
    expect(title()).not.toBe("Paying A");
    expect(db.answers).toHaveLength(2);
  });
});

describe("after a questionnaire was removed", () => {
  const removedWhileAnswering = async (now: CustomInstrument[]) => {
    asks([], [own("A")]);
    await open();
    answerAll(4);
    asks([], now);
  };

  it("the next screen waits for the definitions, so nobody is thanked too early", async () => {
    await removedWhileAnswering([own("N")]);
    const reading = gate();
    db.reading = reading.held;
    await submit();
    expect(title()).toBe("Paying A");
    expect(button().disabled).toBe(true);
    reading.release();
    await pass();
    expect(titles).toEqual(["Paying A", "Paying N"]);
    expect(db.toasts).toEqual([]);
  });

  it("a failed reading moves on too", async () => {
    await removedWhileAnswering([]);
    db.definitionsFail = true;
    await submit();
    expect(title()).toBe("Thank You!");
  });

  it("a reading that never comes back holds nobody", async () => {
    await removedWhileAnswering([]);
    db.reading = gate().held;
    await submit();
    await pass(8_000);
    expect(title()).toBe("Thank You!");
  });

  it("one that is back under the same id is asked", async () => {
    await removedWhileAnswering([]);
    db.definitionsFail = true;
    await submit();
    expect(title()).toBe("Thank You!");
    // The database gives a questionnaire that is put back another revision.
    asks([], [own("A", { revision: 99 })]);
    db.definitionsFail = false;
    await pass(6_000);
    expect(title()).toBe("Paying A");
    expect(pressed()).toBe(0);
    answerAll(3);
    await submit();
    expect(title()).toBe("Thank You!");
    expect(db.answers).toHaveLength(2);
  });
});
