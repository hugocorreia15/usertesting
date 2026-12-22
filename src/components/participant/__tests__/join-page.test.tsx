import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ComponentType } from "react";
import { fakeTables, type FakeTables } from "@/hooks/__tests__/helpers/fake-tables";
import { LangProvider } from "@/lib/i18n";

/**
 * The join page on a link with screening questions or a total (migration 071),
 * with the real join hooks over tables in memory: which step shows, what is
 * asked of the database and what is written.
 */
const holder = vi.hoisted(() => ({ fake: null as unknown as FakeTables }));
vi.mock("@/lib/supabase", () => ({
  setParticipantCodes: vi.fn(),
  supabase: new Proxy({}, { get: (_t, key: string) => (holder.fake.client as Record<string, unknown>)[key] }),
}));

const navigate = vi.hoisted(() => vi.fn());
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: Record<string, unknown>) => ({
    options,
    useParams: () => ({ code: "abc12345" }),
  }),
  useNavigate: () => navigate,
}));
vi.mock("@/hooks/use-participant-sessions", () => ({
  useSessionByJoinCode: () => ({ data: null, isLoading: false }),
}));
vi.mock("@/components/participant/participant-live-view", () => ({
  ParticipantLiveView: () => null,
}));
const toastError = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({ toast: { error: toastError } }));

import { Route } from "@/routes/join/$code";

const JoinPage = Route.options.component as ComponentType;

Element.prototype.hasPointerCapture ??= () => false;
Element.prototype.releasePointerCapture ??= () => {};
Element.prototype.scrollIntoView ??= () => {};
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const QUESTION = "How often do you travel by tram?";
const PHONE = "Which phone do you use?";

const field = (id: string, label: string, sort_order: number) => ({
  id,
  template_id: "template-1",
  label,
  field_type: "select",
  options: ["Every day", "Hardly ever"],
  sort_order,
});

type Reply = { data: unknown; error: { message: string } | null };
let replies: Reply[];
let rpc: ReturnType<typeof vi.fn>;
const answer = (data: unknown): Reply => ({ data, error: null });
const RAW = "canceling statement due to statement timeout";
const noAnswer: Reply = { data: null, error: { message: RAW } };

function link(over: Record<string, unknown> = {}, consent: string | null = null) {
  holder.fake.tables = {
    session_invitations: [
      {
        id: "invitation-1",
        code: "abc12345",
        template_id: "template-1",
        user_id: "owner-1",
        evaluator_name: "The ticket app team",
        selected_task_ids: ["task-1", "task-2"],
        collected_fields: ["name"],
        task_order_strategy: "latin_square",
        is_active: true,
        max_responses: null,
        response_count: 0,
        screening_field_ids: ["tf1"],
        templates: {
          name: "Buying a tram ticket",
          consent_text: consent,
          template_tasks: [{ id: "task-1", name: "Buy a single ticket" }],
          template_participant_fields: [field("tf1", QUESTION, 0), field("tf2", PHONE, 1)],
        },
        ...over,
      },
    ],
    templates: [{ id: "template-1", consent_text: consent }],
    template_tasks: [
      { id: "task-1", is_practice: false },
      { id: "task-2", is_practice: false },
    ],
  };
}
/**
 * The link changes in the database. A new row, because the page holds the one
 * it was given.
 */
const changeLink = (over: Record<string, unknown>) => {
  holder.fake.tables.session_invitations = [{ ...holder.fake.tables.session_invitations[0], ...over }];
};

beforeEach(() => {
  localStorage.setItem("avalux-lang", "en");
  holder.fake = fakeTables();
  replies = [];
  rpc = vi.fn(async (name: string) => {
    if (name !== "screen_invitation") return { data: null, error: null };
    const reply = replies.shift();
    if (!reply) throw new Error("screen_invitation was not expected");
    return reply;
  });
  (holder.fake.client as { rpc: unknown }).rpc = rpc;
  link();
});
afterEach(() => {
  cleanup();
  onlineManager.setOnline(true);
  localStorage.clear();
  navigate.mockReset();
  toastError.mockReset();
  vi.restoreAllMocks();
});

/** For a test that makes something fail, which the page logs. */
const expectErrors = () => vi.spyOn(console, "error").mockImplementation(() => {});

function open() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={qc}>
      <LangProvider>
        <JoinPage />
      </LangProvider>
    </QueryClientProvider>,
  );
  return qc;
}

const asked = () =>
  rpc.mock.calls
    .filter(([name]) => name === "screen_invitation")
    .map(([, args]) => args as { take_place: boolean; attempt: string; answers: unknown });
const writes = () => holder.fake.log.filter((line) => !line.startsWith("select"));
const stored = (table: string) => holder.fake.tables[table] ?? [];
const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
const heading = (name: string) => screen.findByRole("heading", { name });

async function pick(label: string, option: string) {
  fireEvent.keyDown(screen.getByRole("combobox", { name: label }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("option", { name: option }));
}

async function answerAndContinue(option = "Every day") {
  await heading("A few questions first");
  await pick(QUESTION, option);
  fireEvent.click(button("Continue"));
}

async function fillName() {
  const name = await screen.findByLabelText<HTMLInputElement>("Name *");
  fireEvent.change(name, { target: { value: "Participant four" } });
  return name;
}

const press = () => fireEvent.click(button("Join Session"));
const joined = () => waitFor(() => expect(navigate).toHaveBeenCalledOnce());

describe("a screened link", () => {
  it("asks first, then consent, then the details, and joins", async () => {
    link({}, "Taking part is voluntary.");
    replies = [answer("admitted"), answer("admitted")];
    open();

    await heading("A few questions first");
    expect(screen.queryByLabelText("Name *")).toBeNull();
    expect(screen.queryByText("Taking part is voluntary.")).toBeNull();
    expect(screen.queryByText(PHONE)).toBeNull();
    expect(screen.getByRole("group", { name: "Language / Idioma" })).toBeTruthy();

    await answerAndContinue();
    await screen.findByLabelText("Name *");
    expect(asked()).toMatchObject([{ take_place: false, answers: { tf1: "Every day" } }]);
    expect(writes()).toEqual([]);
    // The question already answered is not asked again; the other field is.
    expect(screen.queryByText(QUESTION)).toBeNull();
    expect(screen.getByText(PHONE)).toBeTruthy();
    const consent = screen.getByText("Before you begin");
    expect(consent.compareDocumentPosition(screen.getByLabelText("Name *"))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(document.activeElement).toBe(consent);
    expect(consent.getAttribute("tabindex")).toBe("-1");

    await fillName();
    fireEvent.click(screen.getByRole("checkbox"));
    press();
    await joined();

    expect(asked()).toMatchObject([{ take_place: false }, { take_place: true }]);
    expect(asked()[1].attempt).toBe(asked()[0].attempt);
    expect(asked()[0].attempt).toMatch(/^[0-9a-f-]{36}$/);
    expect(stored("participant_field_values")).toMatchObject([
      { field_id: "tf1", value: "Every day" },
    ]);
    expect(stored("test_sessions")).toHaveLength(1);
  });

  it("moves to the page title when there is no consent text", async () => {
    link({ collected_fields: [] });
    changeLink({
      templates: {
        name: "Buying a tram ticket",
        consent_text: null,
        template_tasks: [],
        template_participant_fields: [field("tf1", QUESTION, 0)],
      },
    });
    replies = [answer("admitted")];
    open();
    await answerAndContinue();
    const title = await heading("Join Usability Test");
    await waitFor(() => expect(document.activeElement).toBe(title));
  });

  it.each([
    ["not_eligible", "Thank you for your interest", "people with a different profile"],
    ["group_full", "Thank you for your interest", "who answered as you did"],
    ["link_full", "This study is full", "everyone it needs"],
    ["closed", "Invalid or expired link", "no longer active"],
  ])("turns away at Continue: %s", async (outcome, title, sentence) => {
    replies = [answer(outcome)];
    open();
    await answerAndContinue("Hardly ever");

    const shown = await heading(title);
    expect(screen.getByRole("alert").textContent).toContain(sentence);
    expect(screen.getByRole("alert").textContent).toContain("Nothing you entered has been kept.");
    expect(document.activeElement).toBe(shown);
    expect(document.body.textContent).not.toContain("Hardly ever");
    expect(document.body.textContent).not.toContain("Screening refused");
    expect(screen.getByRole("group", { name: "Language / Idioma" })).toBeTruthy();
    expect(screen.queryByLabelText("Name *")).toBeNull();
    expect(toastError).not.toHaveBeenCalled();
    expect(writes()).toEqual([]);
  });

  it("turns away at Join, having written nothing", async () => {
    replies = [answer("admitted"), answer("group_full")];
    open();
    await answerAndContinue();
    await fillName();
    press();

    const shown = await heading("Thank you for your interest");
    expect(screen.getByRole("alert").textContent).toContain("Nothing you entered has been kept.");
    expect(document.activeElement).toBe(shown);
    expect(toastError).not.toHaveBeenCalled();
    expect(writes()).toEqual([]);
    expect(navigate).not.toHaveBeenCalled();
  });

  it("stays on the questions when the check fails, in the page's words", async () => {
    expectErrors();
    localStorage.setItem("avalux-lang", "pt");
    replies = [noAnswer, answer("admitted")];
    open();
    await heading("Primeiro, algumas perguntas");
    await pick(QUESTION, "Every day");
    fireEvent.click(button("Continuar"));

    await waitFor(() =>
      expect(toastError.mock.calls).toEqual([
        ["Não foi possível verificar as respostas. Verifique a ligação e tente novamente."],
      ]),
    );
    await waitFor(() => expect(button("Continuar").disabled).toBe(false));
    fireEvent.click(button("Continuar"));
    await screen.findByLabelText("Nome *");
    expect(asked()[1].attempt).toBe(asked()[0].attempt);
  });

  it("makes a new attempt id when an answer changes, and only then", async () => {
    expectErrors();
    replies = [noAnswer, noAnswer, answer("group_full")];
    open();
    await answerAndContinue();
    await waitFor(() => expect(button("Continue").disabled).toBe(false));
    fireEvent.click(button("Continue"));
    await waitFor(() => expect(asked()).toHaveLength(2));
    await waitFor(() => expect(button("Continue").disabled).toBe(false));
    await pick(QUESTION, "Hardly ever");
    fireEvent.click(button("Continue"));
    await heading("Thank you for your interest");

    const [first, again, changed] = asked().map((a) => a.attempt);
    expect(again).toBe(first);
    expect(changed).not.toBe(first);
  });

  it.each([
    ["the check gives no answer", "check"],
    ["a write fails", "write"],
  ])("keeps the form and the attempt when %s at Join, and never says full", async (_n, how) => {
    expectErrors();
    link({ max_responses: 3, response_count: 2 });
    replies = [answer("admitted"), how === "check" ? noAnswer : answer("admitted"), answer("admitted")];
    if (how === "write") holder.fake.failWrites.add("participants");
    const qc = open();
    await answerAndContinue();
    const name = await fillName();
    press();
    await waitFor(() => expect(toastError).toHaveBeenCalledOnce());
    if (how === "check") {
      expect(toastError.mock.calls[0]).toEqual([
        "We couldn't check your answers. Check your connection and try again.",
      ]);
    }

    // Their place, if it was taken, was the last one.
    changeLink({ response_count: 3 });
    await qc.refetchQueries({ queryKey: ["invitations", "code"] });
    expect(qc.getQueryData(["invitations", "code", "abc12345"])).toMatchObject({ response_count: 3 });
    await waitFor(() => expect(button("Join Session").disabled).toBe(false));
    expect(screen.queryByRole("heading", { name: "This study is full" })).toBeNull();
    expect(name.value).toBe("Participant four");

    holder.fake.failWrites.clear();
    press();
    await joined();
    const attempts = asked().map((a) => a.attempt);
    expect(new Set(attempts).size).toBe(1);
    expect(stored("test_sessions")).toHaveLength(1);
  });

  it("does not put 'invalid link' over the form when reading the link again fails", async () => {
    expectErrors();
    replies = [answer("admitted"), noAnswer];
    const qc = open();
    await answerAndContinue();
    await fillName();
    press();
    await waitFor(() => expect(toastError).toHaveBeenCalledOnce());

    holder.fake.failReads.add("session_invitations");
    await qc.refetchQueries({ queryKey: ["invitations", "code"] });
    await waitFor(() =>
      expect(qc.getQueryState(["invitations", "code", "abc12345"])?.status).toBe("error"),
    );
    expect(screen.getByLabelText<HTMLInputElement>("Name *").value).toBe("Participant four");
  });

  it("orders the tasks by the count read before the place was taken", async () => {
    // Latin square on two tasks: a count of 0 keeps the order, 1 swaps them.
    link({ max_responses: 5 }, "Voluntary.");
    replies = [answer("admitted"), answer("admitted"), answer("admitted")];
    const qc = open();
    await answerAndContinue();
    await fillName();
    fireEvent.click(screen.getByRole("checkbox"));

    holder.fake.tables.templates[0].consent_text = "Voluntary. Recorded.";
    const { templates } = holder.fake.tables.session_invitations[0];
    changeLink({
      response_count: 1,
      templates: { ...(templates as object), consent_text: "Voluntary. Recorded." },
    });
    press();
    await screen.findByText("Voluntary. Recorded.");
    await waitFor(() => expect(qc.isFetching()).toBe(0));

    fireEvent.click(screen.getByRole("checkbox"));
    press();
    await joined();
    expect(stored("task_results").map((r) => r.task_id)).toEqual(["task-1", "task-2"]);
  });

  it("says full before asking anything, and speaks of nothing entered", async () => {
    link({ max_responses: 3, response_count: 3 });
    open();
    await heading("This study is full");
    expect(document.body.textContent).not.toContain("Nothing you entered");
    expect(screen.getByRole("group", { name: "Language / Idioma" })).toBeTruthy();
    expect(asked()).toEqual([]);
  });

  it("shows the invalid link card when a question cannot be asked", async () => {
    link({ screening_field_ids: ["gone"] });
    open();
    await heading("Invalid or expired link");
    expect(asked()).toEqual([]);
  });
});

describe("a link with only a total", () => {
  it("shows no step and takes its place at Join, with no answers", async () => {
    link({ screening_field_ids: [], max_responses: 3 });
    replies = [answer("admitted")];
    open();
    await fillName();
    expect(screen.queryByText("A few questions first")).toBeNull();
    press();
    await joined();
    expect(asked()).toMatchObject([{ take_place: true, answers: {} }]);
    expect(rpc.mock.calls.map(([name]) => name)).toEqual(["screen_invitation"]);
  });
});

describe("what the outcome card says was kept", () => {
  const KEPT = "Nothing you entered has been kept.";
  const card = () => screen.getByRole("alert").textContent;

  /** Admitted at Continue, the details typed, and a Join that fails. */
  async function failThenRefuse(consent: string | null, fail: () => void) {
    link({ max_responses: 3 }, consent);
    replies = [answer("admitted"), answer("admitted"), answer("closed")];
    expectErrors();
    open();
    await answerAndContinue();
    await fillName();
    if (consent) fireEvent.click(screen.getByRole("checkbox"));
    fail();
    press();
    await waitFor(() => expect(toastError).toHaveBeenCalledOnce());
    if (consent) {
      await waitFor(() => expect(button("Join Session").disabled).toBe(true));
      fireEvent.click(screen.getByRole("checkbox"));
    }
    await waitFor(() => expect(button("Join Session").disabled).toBe(false));
    press();
    await heading("Invalid or expired link");
  }

  it("says nothing was kept after a consent change found before any write", async () => {
    await failThenRefuse("Voluntary.", () => {
      holder.fake.tables.templates = [{ id: "template-1", consent_text: "Voluntary. Recorded." }];
      const { templates } = holder.fake.tables.session_invitations[0];
      changeLink({ templates: { ...(templates as object), consent_text: "Voluntary. Recorded." } });
    });
    expect(card()).toContain(KEPT);
  });

  it("does not say it after the database refused the consent, past the participant row", async () => {
    await failThenRefuse("Voluntary.", () => {
      const client = holder.fake.client as { from: (table: string) => unknown };
      const from = client.from;
      const error = { message: "refused", details: "consent_text_changed" };
      client.from = (table) =>
        table === "test_sessions"
          ? { insert: () => ({ select: () => ({ single: async () => ({ data: null, error }) }) }) }
          : from(table);
    });
    expect(stored("participants")).toHaveLength(1);
    expect(card()).not.toContain(KEPT);
  });

  it.each(["participants", "participant_field_values", "test_sessions"])(
    "does not say it after a Join failed writing %s",
    async (table) => {
      await failThenRefuse(null, () => holder.fake.failWrites.add(table));
      expect(card()).not.toContain(KEPT);
    },
  );

  it.each([
    ["an answer picked", { screening_field_ids: ["tf1"] }],
    ["a name typed", { screening_field_ids: [] }],
  ])("says it when the link is found full with %s and no Join sent", async (_n, over) => {
    link({ ...over, max_responses: 3 });
    const qc = open();
    if (over.screening_field_ids.length) {
      await heading("A few questions first");
      await pick(QUESTION, "Every day");
    } else {
      await fillName();
    }
    changeLink({ response_count: 3 });
    await qc.refetchQueries({ queryKey: ["invitations", "code"] });
    await heading("This study is full");
    expect(card()).toContain(KEPT);
  });

  it("keeps the thank you card when the link closes afterwards", async () => {
    replies = [answer("not_eligible")];
    const qc = open();
    await answerAndContinue();
    await heading("Thank you for your interest");

    holder.fake.failReads.add("session_invitations");
    await qc.refetchQueries({ queryKey: ["invitations", "code"] });
    await waitFor(() =>
      expect(qc.getQueryState(["invitations", "code", "abc12345"])?.status).toBe("error"),
    );
    expect(screen.getByRole("heading", { name: "Thank you for your interest" })).toBeTruthy();
  });
});

describe("a failed check", () => {
  const CHECK_FAILED = "We couldn't check your answers. Check your connection and try again.";

  /** Where a browser leaves the focus of a button it has just disabled. */
  async function continueAndLoseFocus() {
    await heading("A few questions first");
    await pick(QUESTION, "Every day");
    const box = screen.getByRole("combobox", { name: QUESTION });
    await waitFor(() => expect(document.activeElement).toBe(box));
    box.blur();
    // The reply takes a moment, as a request does, so the page is seen waiting.
    let reply = () => {};
    rpc.mockImplementationOnce(
      () => new Promise<Reply>((resolve) => (reply = () => resolve(noAnswer))),
    );
    fireEvent.click(button("Continue"));
    await screen.findByRole("button", { name: "Checking..." });
    return () => reply();
  }

  it("gives the keyboard back to Continue", async () => {
    expectErrors();
    open();
    const reply = await continueAndLoseFocus();
    reply();
    await waitFor(() => expect(toastError).toHaveBeenCalledOnce());
    await waitFor(() => expect(document.activeElement).toBe(button("Continue")));
  });

  it("leaves the keyboard where it was taken meanwhile", async () => {
    expectErrors();
    open();
    const reply = await continueAndLoseFocus();
    const toggle = screen.getByRole("button", { name: "pt" });
    toggle.focus();
    reply();
    await waitFor(() => expect(toastError).toHaveBeenCalledOnce());
    await waitFor(() => expect(button("Continue").disabled).toBe(false));
    expect(document.activeElement).toBe(toggle);
  });

  it("is said while offline, and leaves the answers usable", async () => {
    expectErrors();
    replies = [noAnswer];
    open();
    await heading("A few questions first");
    await pick(QUESTION, "Every day");
    onlineManager.setOnline(false);
    fireEvent.click(button("Continue"));

    await waitFor(() => expect(toastError.mock.calls).toEqual([[CHECK_FAILED]]));
    await waitFor(() => expect(button("Continue").disabled).toBe(false));
    expect(screen.getByRole("combobox", { name: QUESTION }).matches(":disabled")).toBe(false);
  });

  it("speaks of no answers on a link with only a total", async () => {
    link({ screening_field_ids: [], max_responses: 3 });
    expectErrors();
    replies = [noAnswer];
    open();
    await fillName();
    press();
    await waitFor(() =>
      expect(toastError.mock.calls).toEqual([["Failed to join session. Please try again."]]),
    );
  });

  it("at Join, then the link fills and the retry is refused", async () => {
    link({ max_responses: 3, response_count: 2 });
    expectErrors();
    replies = [answer("admitted"), noAnswer, answer("link_full")];
    const qc = open();
    await answerAndContinue();
    await fillName();
    press();
    await waitFor(() => expect(toastError).toHaveBeenCalledOnce());

    changeLink({ response_count: 3 });
    await qc.refetchQueries({ queryKey: ["invitations", "code"] });
    await waitFor(() => expect(button("Join Session").disabled).toBe(false));
    press();
    await heading("This study is full");
    expect(screen.getByRole("alert").textContent).toContain("Nothing you entered has been kept.");
    expect(writes()).toEqual([]);
  });
});

describe("over plain http, where crypto.randomUUID is missing", () => {
  const real = Object.getOwnPropertyDescriptor(crypto, "randomUUID");
  beforeEach(() => {
    Object.defineProperty(crypto, "randomUUID", { value: undefined, configurable: true });
  });
  afterEach(() => {
    if (real) Object.defineProperty(crypto, "randomUUID", real);
    else delete (crypto as { randomUUID?: unknown }).randomUUID;
  });

  it("an ordinary link renders and joins", async () => {
    link({ screening_field_ids: [] });
    open();
    await fillName();
    press();
    await joined();
  });

  it("a screened link joins, with a UUID for the attempt", async () => {
    replies = [answer("admitted"), answer("admitted")];
    open();
    await answerAndContinue();
    await fillName();
    press();
    await joined();
    expect(asked()[1].attempt).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  });
});

describe("an ordinary link", () => {
  it("that is personal shows no step and is consumed", async () => {
    link({ screening_field_ids: [], max_responses: 1 });
    open();
    await fillName();
    expect(screen.queryByText("A few questions first")).toBeNull();
    press();
    await joined();
    expect(rpc.mock.calls.map(([name]) => name)).toEqual(["consume_invitation"]);
  });

  it("never sees the step and asks nothing about screening", async () => {
    link({ screening_field_ids: [] });
    open();
    await fillName();
    expect(screen.queryByText("A few questions first")).toBeNull();
    // Nothing changed step, so the keyboard is left where it was.
    expect(document.activeElement).toBe(document.body);
    press();
    await joined();
    expect(asked()).toEqual([]);
    expect(rpc.mock.calls.map(([name]) => name)).toEqual(["consume_invitation"]);
  });
});
