import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

/**
 * The participant's screen, driven by a session as the participant sees it.
 *
 * Written for a bug reported on the Calibration Room template: the participant
 * never got the last task's questions and went straight to "session complete".
 * The step ordering itself was right and tested; what broke it was an early
 * return in the component that ran before that ordering was consulted. A test
 * of the pure function could not see it, so this one renders the component.
 */

let session: unknown;
const submitMutate = vi.hoisted(() => vi.fn());
const closing = vi.hoisted(() => ({
  interview: vi.fn(),
  sus: vi.fn(),
  instrument: vi.fn(),
  refresh: vi.fn(),
  reloadDefinitions: vi.fn(),
  toast: vi.fn(),
  scrolledTo: vi.fn(),
}));
/** Whether React Query holds each save back, as it does without a connection. */
const waiting = vi.hoisted(() => ({ interview: false, sus: false, instrument: false }));

vi.mock("sonner", () => ({ toast: { error: closing.toast } }));

vi.mock("@/hooks/use-participant-sessions", () => ({
  useParticipantLiveSession: () => ({
    data: session,
    isLoading: false,
    refresh: closing.refresh,
    reloadDefinitions: closing.reloadDefinitions,
  }),
  useSubmitParticipantAnswers: () => ({ mutateAsync: submitMutate, isPending: false }),
  useCreateParticipantSusAnswers: () => ({ mutateAsync: closing.sus, isPaused: waiting.sus }),
  useSubmitInstrumentAnswers: () => ({ mutateAsync: closing.instrument, isPaused: waiting.instrument }),
  useUpdateParticipantInterviewAnswer: () => ({ mutateAsync: closing.interview, isPaused: waiting.interview }),
}));

vi.mock("@/lib/monitoring", () => ({ setSessionContext: vi.fn() }));

import { ParticipantLiveView } from "../participant-live-view";

afterEach(() => {
  cleanup();
  submitMutate.mockReset();
  for (const mock of Object.values(closing)) mock.mockReset();
  waiting.interview = waiting.sus = waiting.instrument = false;
});
beforeEach(() => {
  // jsdom has no layout, so it has no scrollIntoView either.
  Element.prototype.scrollIntoView = function (this: Element) {
    closing.scrolledTo(this.textContent);
  };
  closing.refresh.mockResolvedValue(undefined);
});

const task = (over: Record<string, unknown>) => ({
  id: "tr",
  sort_order: 0,
  seq_rating: 6,
  completion_status: "success",
  task_question_answers: [],
  template_tasks: {
    id: "tt",
    name: "A task",
    description: null,
    task_questions: [],
  },
  ...over,
});

/** A template with no SUS, no interview and no instruments, like Calibration Room. */
const noClosingSteps = {
  id: "s",
  status: "completed",
  user_id: "u",
  join_code: "fd350c90",
  template_id: "t",
  current_task_index: 1,
  instrument_answers: [],
  interview_answers: [],
  sus_answers: [],
  templates: { instruments: [], template_questions: [] },
};

describe("the last task's questions on a template without SUS", () => {
  it("are shown, rather than the participant being sent away", () => {
    session = {
      ...noClosingSteps,
      task_results: [
        task({
          id: "tr1",
          sort_order: 0,
          task_question_answers: [{ id: "a1", question_id: "q1" }],
          template_tasks: {
            id: "t1", name: "First task", description: null,
            task_questions: [{ id: "q1", question_text: "How was it?", question_type: "open", sort_order: 0 }],
          },
        }),
        task({
          id: "tr2",
          sort_order: 1,
          task_question_answers: [],
          template_tasks: {
            id: "t2", name: "Calibrate the room", description: null,
            task_questions: [{ id: "q2", question_text: "Was the calibration clear?", question_type: "open", sort_order: 0 }],
          },
        }),
      ],
    };

    render(<ParticipantLiveView sessionId="s" />);

    // The evaluator marked the session completed straight after the last SEQ
    // rating, but this participant still owes that task's questions.
    expect(screen.getByText("Calibrate the room")).toBeTruthy();
    expect(screen.getByText("Was the calibration clear?")).toBeTruthy();
  });

  it("are not asked again once answered, and the participant is thanked", () => {
    session = {
      ...noClosingSteps,
      task_results: [
        task({
          id: "tr2",
          sort_order: 0,
          task_question_answers: [{ id: "a2", question_id: "q2" }],
          template_tasks: {
            id: "t2", name: "Calibrate the room", description: null,
            task_questions: [{ id: "q2", question_text: "Was the calibration clear?", question_type: "open", sort_order: 0 }],
          },
        }),
      ],
    };

    render(<ParticipantLiveView sessionId="s" />);
    expect(screen.queryByText("Was the calibration clear?")).toBeNull();
    // Whatever the thank-you wording is, the task form is gone.
    expect(screen.queryByText("Calibrate the room")).toBeNull();
  });
});

describe("the language switch", () => {
  // The join page draws one above the title in every state. This view used to
  // draw a second beside its progress badge, so a desktop showed two.
  const languageToggles = () =>
    screen.queryAllByRole("group", { name: /language/i });

  it("is not drawn again while the participant is waiting between tasks", () => {
    session = {
      ...noClosingSteps,
      status: "in_progress",
      current_task_index: 0,
      task_results: [
        task({
          id: "tr1",
          completion_status: null,
          template_tasks: { id: "t1", name: "First task", description: null, task_questions: [] },
        }),
      ],
    };
    render(<ParticipantLiveView sessionId="s" />);
    expect(languageToggles()).toHaveLength(0);
  });

  it("is not drawn again while the participant is answering a task", () => {
    session = {
      ...noClosingSteps,
      status: "in_progress",
      task_results: [
        task({
          id: "tr1",
          task_question_answers: [],
          template_tasks: {
            id: "t1", name: "First task", description: null,
            task_questions: [{ id: "q1", question_text: "How was it?", question_type: "open", sort_order: 0 }],
          },
        }),
      ],
    };
    render(<ParticipantLiveView sessionId="s" />);
    expect(screen.getByText("How was it?")).toBeTruthy();
    expect(languageToggles()).toHaveLength(0);
  });
});

describe("the end-of-task form", () => {
  const meters = (over: Record<string, unknown> = {}) =>
    task({
      id: "tr1",
      template_tasks: {
        id: "t1", name: "Read the meters", description: null,
        task_questions: [
          { id: "m1", question_text: "Meter 1", question_type: "number", answer_timing: "during", sort_order: 0 },
          { id: "m2", question_text: "Meter 2", question_type: "number", answer_timing: "during", sort_order: 1 },
          { id: "q1", question_text: "How was it?", question_type: "open", answer_timing: "after", sort_order: 2 },
        ],
      },
      ...over,
    });

  it("shows only the end-of-task questions and submits no during-task id", async () => {
    submitMutate.mockResolvedValue(undefined);
    session = {
      ...noClosingSteps,
      status: "in_progress",
      task_results: [meters({ task_question_answers: [{ id: "a1", question_id: "m1" }] })],
    };
    render(<ParticipantLiveView sessionId="s" />);

    expect(screen.getByText("How was it?")).toBeTruthy();
    expect(screen.queryByText("Meter 1")).toBeNull();
    expect(screen.queryByText("Meter 2")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /submit/i }));
    await waitFor(() => expect(submitMutate).toHaveBeenCalledTimes(1));
    const sent = submitMutate.mock.calls[0][0].answers.map(
      (a: { question_id: string }) => a.question_id,
    );
    expect(sent).toEqual(["q1"]);
  });

  it("does not appear for a task whose only questions are during-task ones", () => {
    session = {
      ...noClosingSteps,
      status: "in_progress",
      task_results: [
        meters({
          template_tasks: {
            id: "t1", name: "Read the meters", description: null,
            task_questions: [
              { id: "m1", question_text: "Meter 1", question_type: "number", answer_timing: "during", sort_order: 0 },
            ],
          },
        }),
      ],
    };
    render(<ParticipantLiveView sessionId="s" />);
    expect(screen.queryByText("Meter 1")).toBeNull();
    expect(screen.queryByRole("button", { name: /submit/i })).toBeNull();
  });

  it("is asked again after the task is reset and closed once more, without a remount", async () => {
    submitMutate.mockResolvedValue(undefined);
    const asked = (answers: unknown[], completion_status: string | null) =>
      task({
        id: "tr1",
        completion_status,
        task_question_answers: answers,
        template_tasks: {
          id: "t1", name: "First task", description: null,
          task_questions: [{ id: "q1", question_text: "How was it?", question_type: "open", sort_order: 0 }],
        },
      });
    const open = (tr: unknown) => ({ ...noClosingSteps, status: "in_progress", task_results: [tr] });

    session = open(asked([], "success"));
    const { rerender } = render(<ParticipantLiveView sessionId="s" />);
    fireEvent.click(screen.getByRole("button", { name: /submit/i }));
    // Answered: the participant's own record says so before the server's does.
    await waitFor(() => expect(screen.queryByText("How was it?")).toBeNull());

    // "Reset task": completion_status goes back to null, the answers are gone.
    session = open(asked([], null));
    rerender(<ParticipantLiveView sessionId="s" />);
    // Closed again.
    session = open(asked([], "success"));
    rerender(<ParticipantLiveView sessionId="s" />);

    expect(screen.getByText("How was it?")).toBeTruthy();
  });
});

describe("the closing questionnaires", () => {
  const CHANGED = "This questionnaire was changed while you had it open. Please answer it again.";
  const NOT_SAVED = "Could not save your answers. Please try again.";

  const own = (id: string, over: Record<string, unknown> = {}) => ({
    id,
    template_id: "t",
    name: `Paying ${id}`,
    instructions: "Think of the ticket you just bought.",
    source: null,
    language: "en",
    scale_min: 1,
    scale_max: 5,
    low_anchor: "Not at all",
    high_anchor: "Completely",
    scoring: "mean",
    items: [
      { number: 1, text: `${id}: paying felt safe.`, reversed: false, subscale: null, low_anchor: null, high_anchor: null },
      { number: 2, text: `${id}: I knew the price.`, reversed: false, subscale: null, low_anchor: null, high_anchor: null },
    ],
    sort_order: 0,
    revision: 1734502211,
    archived_at: null,
    superseded_by: null,
    created_at: "2026-12-01T00:00:00Z",
    ...over,
  });
  const reworded = (id: string, revision = 1734502212) =>
    own(id, {
      revision,
      items: own(id).items.map((i) => ({ ...i, text: `${i.text} (new wording)` })),
    });

  const finished = (
    instruments: string[],
    custom_instruments: unknown[],
    over: Record<string, unknown> = {},
  ) => ({
    ...noClosingSteps,
    task_results: [],
    templates: { instruments, template_questions: [], custom_instruments },
    ...over,
  });
  const open = (s: unknown) => {
    session = s;
    const view = render(<ParticipantLiveView sessionId="s" />);
    return {
      /** What a later read of the session or of its questionnaires brings. */
      reads: (next: unknown) => {
        session = next;
        view.rerender(<ParticipantLiveView sessionId="s" />);
      },
    };
  };
  const answerAll = (score: string) => {
    for (const b of screen.getAllByRole("button", { name: new RegExp(`^Rating ${score} of`) })) fireEvent.click(b);
  };
  const submitButton = () => screen.getByRole("button", { name: /^Submit/ }) as HTMLButtonElement;
  const pressed = () => screen.queryAllByRole("button", { pressed: true }).length;
  const submit = () => fireEvent.click(submitButton());
  /** Lets the handler run on after the reply. */
  const settle = () => act(async () => {});
  const thanked = () => screen.queryByText("Thank You!") !== null;
  /** A reply that is still on its way. */
  const slow = (mock: typeof closing.sus) => {
    let resolve!: () => void;
    let reject!: (e: unknown) => void;
    mock.mockReturnValueOnce(new Promise<void>((res, rej) => ((resolve = res), (reject = rej))));
    return {
      saved: () => act(async () => resolve()),
      refused: (e: unknown) => act(async () => reject(e)),
    };
  };

  it("after SUS, shows the evaluator's questionnaire in its own words", async () => {
    open(finished(["sus"], [own("A")]));
    answerAll("4");
    submit();
    await settle();
    expect(screen.getByRole("heading", { name: "Paying A" })).toBeTruthy();
    expect(screen.getByText("Think of the ticket you just bought.")).toBeTruthy();
    expect(screen.getByText("A: paying felt safe.")).toBeTruthy();
    expect(screen.getAllByText("Completely")).toHaveLength(2);

    answerAll("5");
    submit();
    await settle();
    expect(closing.instrument.mock.calls).toEqual([
      [
        {
          session_id: "s",
          instrument: "custom:A",
          revision: 1734502211,
          answers: [{ item_number: 1, score: 5 }, { item_number: 2, score: 5 }],
        },
      ],
    ]);
    expect(thanked()).toBe(true);
    expect(closing.toast).not.toHaveBeenCalled();
  });

  it("a session that answered the earlier version is thanked", () => {
    const versions = [own("v1", { archived_at: "2026-12-02T00:00:00Z", superseded_by: "v2" }), own("v2")];
    open(
      finished([], versions, {
        instrument_answers: [1, 2].map((n) => ({ id: `${n}`, instrument: "custom:v1", item_number: n, score: 3 })),
      }),
    );
    expect(thanked()).toBe(true);
  });

  it("a duplicate submit moves on without an error and reads the answers again", async () => {
    closing.instrument.mockRejectedValueOnce({ code: "23505", message: "duplicate key" });
    closing.refresh.mockRejectedValue(new Error("down"));
    open(finished([], [own("A"), own("B", { sort_order: 1 })]));
    answerAll("2");
    submit();
    await settle();
    expect(screen.getByText("Paying B")).toBeTruthy();
    expect(pressed()).toBe(0);
    expect(closing.refresh).toHaveBeenCalledTimes(1);
    expect(closing.toast).not.toHaveBeenCalled();
  });

  it("a changed questionnaire is asked again, empty, with its message", async () => {
    closing.instrument.mockRejectedValueOnce({ code: "23514", message: "questionnaire changed" });
    const { reads } = open(finished([], [own("A")]));
    answerAll("2");
    submit();
    await settle();
    expect(closing.reloadDefinitions).toHaveBeenCalledTimes(1);
    expect(closing.toast.mock.calls.map(([text]) => text)).toEqual([CHANGED]);

    reads(finished([], [reworded("A")]));
    expect(screen.getByText("A: paying felt safe. (new wording)")).toBeTruthy();
    expect(pressed()).toBe(0);
    expect(submitButton().disabled).toBe(true);
    // Told again if the reading was slow, in the place of the first and not under it.
    const ids = closing.toast.mock.calls.map(([, options]) => options?.id);
    expect(ids[0]).toBeTruthy();
    expect(new Set(ids).size).toBe(1);

    answerAll("3");
    submit();
    await settle();
    expect(closing.instrument.mock.calls[1][0]).toMatchObject({ instrument: "custom:A", revision: 1734502212 });
    expect(thanked()).toBe(true);
  });

  it("a questionnaire removed meanwhile is skipped", async () => {
    closing.instrument.mockRejectedValueOnce({ code: "23514", message: "questionnaire removed" });
    open(finished([], [own("A"), own("B", { sort_order: 1 })]));
    answerAll("2");
    submit();
    await settle();
    expect(screen.getByText("Paying B")).toBeTruthy();
    expect(closing.reloadDefinitions).toHaveBeenCalledTimes(1);
    expect(closing.toast).not.toHaveBeenCalled();
  });

  it.each([
    ["an own questionnaire", [], [own("A")], 2],
    ["UEQ-S", ["ueq_s"], [], 8],
  ])("a failed submit keeps the answers on screen and says they were not saved: %s", async (_, instruments, custom, items) => {
    closing.instrument.mockRejectedValueOnce(new Error("TypeError: Failed to fetch"));
    open(finished(instruments, custom));
    answerAll("3");
    submit();
    await settle();
    expect(closing.toast.mock.calls.map(([text]) => text)).toEqual([NOT_SAVED]);
    expect(pressed()).toBe(items);
    expect(screen.getAllByRole("button").some((b) => b.matches(":disabled"))).toBe(false);

    submit();
    await settle();
    expect(closing.instrument).toHaveBeenCalledTimes(2);
    expect(thanked()).toBe(true);
  });

  it("SUS that could not be saved stays with its answers, and can be sent again", async () => {
    closing.sus.mockRejectedValueOnce(new Error("TypeError: Failed to fetch"));
    open(finished(["sus"], []));
    answerAll("3");
    submit();
    await settle();
    expect(closing.toast.mock.calls.map(([text]) => text)).toEqual([NOT_SAVED]);
    expect(pressed()).toBe(10);

    submit();
    await settle();
    expect(thanked()).toBe(true);
    expect(closing.toast).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["SUS", ["sus"], [], closing.sus],
    ["NASA-TLX", ["nasa_tlx"], [], closing.instrument],
    ["UEQ-S", ["ueq_s"], [], closing.instrument],
    ["an own questionnaire", [], [own("A")], closing.instrument],
  ])("on a slow connection %s stays until it is saved, and a double press sends it once", async (_, instruments, custom, mock) => {
    const reply = slow(mock);
    open(finished(instruments, custom));
    if (instruments[0] === "nasa_tlx") {
      for (const slider of screen.getAllByRole("slider")) fireEvent.change(slider, { target: { value: "20" } });
    } else answerAll("3");
    const button = submitButton();
    fireEvent.click(button);
    fireEvent.click(button);
    expect(mock).toHaveBeenCalledTimes(1);
    expect(submitButton().textContent).toBe("Submitting...");
    expect(submitButton().disabled).toBe(true);
    // What is on its way can't be changed: a new tap would show and not be saved.
    const fields = () => screen.queryAllByRole(instruments[0] === "nasa_tlx" ? "slider" : "button", { name: /^(?!Submit)/ });
    expect(fields().length).toBeGreaterThan(0);
    expect(fields().every((f) => f.matches(":disabled"))).toBe(true);
    expect(thanked()).toBe(false);
    await reply.saved();
    expect(thanked()).toBe(true);
  });

  it("new wording that arrives while somebody is answering empties the form and says so", () => {
    const { reads } = open(finished([], [own("A")]));
    answerAll("2");
    reads(finished([], [reworded("A")]));
    expect(screen.getByText("A: paying felt safe. (new wording)")).toBeTruthy();
    expect(pressed()).toBe(0);
    expect(closing.toast.mock.calls.map(([text]) => text)).toEqual([CHANGED]);
    // Answering the new wording, and reading it again, says nothing more.
    answerAll("4");
    reads(finished([], [reworded("A")]));
    expect(pressed()).toBe(2);
    expect(closing.toast).toHaveBeenCalledTimes(1);
  });

  it("a new version that replaces the one being answered says so too", () => {
    const { reads } = open(finished([], [own("v1")]));
    answerAll("2");
    reads(finished([], [own("v1", { archived_at: "2026-12-02T00:00:00Z", superseded_by: "v2" }), own("v2")]));
    expect(screen.getByText("Paying v2")).toBeTruthy();
    expect(closing.toast.mock.calls.map(([text]) => text)).toEqual([CHANGED]);
  });

  it("says nothing about new wording to somebody who had not answered yet", () => {
    const { reads } = open(finished([], [own("A")]));
    reads(finished([], [reworded("A")]));
    expect(screen.getByText("A: paying felt safe. (new wording)")).toBeTruthy();
    expect(closing.toast).not.toHaveBeenCalled();
  });

  it("a questionnaire put before the one being answered waits its turn", async () => {
    const { reads } = open(finished([], [own("B", { sort_order: 1 })]));
    answerAll("2");
    reads(finished([], [own("A"), own("B", { sort_order: 1 })]));
    expect(screen.getByText("Paying B")).toBeTruthy();
    expect(pressed()).toBe(2);
    submit();
    await settle();
    expect(screen.getByText("Paying A")).toBeTruthy();
  });

  it("a version replaced while its answers are on their way is not asked again once they are saved", async () => {
    const reply = slow(closing.instrument);
    const { reads } = open(finished([], [own("v1")]));
    answerAll("2");
    submit();
    reads(finished([], [own("v1", { archived_at: "2026-12-02T00:00:00Z", superseded_by: "v2" }), own("v2")]));
    expect(screen.getByText("Paying v1")).toBeTruthy();
    await reply.saved();
    expect(thanked()).toBe(true);
    expect(closing.toast).not.toHaveBeenCalled();
  });

  describe("opening at the title", () => {
    const focused = () => document.activeElement?.textContent;
    const openedAt = () => closing.scrolledTo.mock.calls.map(([title]) => title);

    it("each step goes to its title, down to the thanks, but not the first one of the page", async () => {
      open(finished(["sus", "ueq_s"], [own("A")]));
      expect(document.activeElement).toBe(document.body);
      expect(openedAt()).toEqual([]);

      for (const title of ["UEQ-S", "Paying A", "Thank You!"]) {
        answerAll("3");
        submit();
        await settle();
        expect(focused()).toBe(title);
        expect(document.activeElement?.tagName).toBe("H2");
        expect(document.activeElement?.getAttribute("tabindex")).toBe("-1");
      }
      expect(openedAt()).toEqual(["UEQ-S", "Paying A", "Thank You!"]);
    });

    it("the first closing step does when the evaluator ends the session under the participant", () => {
      const { reads } = open({ ...finished(["sus"], []), status: "in_progress" });
      reads(finished(["sus"], []));
      expect(focused()).toBe(screen.getByRole("heading", { level: 2 }).textContent);
      expect(openedAt()).toHaveLength(1);
    });

    it("nothing moves on the first page after it was loading", () => {
      const { reads } = open(undefined);
      reads(finished(["sus"], []));
      expect(openedAt()).toEqual([]);
    });

    it("nothing moves while somebody is answering, or when the save fails", async () => {
      closing.instrument.mockRejectedValueOnce(new Error("network"));
      const { reads } = open(finished([], [own("B", { sort_order: 1 })]));
      answerAll("2");
      reads(finished([], [own("A"), own("B", { sort_order: 1 })]));
      submit();
      await settle();
      expect(screen.getByText("Paying B")).toBeTruthy();
      expect(openedAt()).toEqual([]);
    });

    it("new wording of the same questionnaire starts again at the title, with its message", () => {
      const { reads } = open(finished([], [own("A")]));
      answerAll("2");
      reads(finished([], [reworded("A")]));
      expect(openedAt()).toEqual(["Paying A"]);
      expect(focused()).toBe("Paying A");
      expect(closing.toast.mock.calls.map(([text]) => text)).toEqual([CHANGED]);
    });
  });

  it.each([
    ["SUS", "sus", ["sus"], []],
    ["UEQ-S", "instrument", ["ueq_s"], []],
    ["an own questionnaire", "instrument", [], [own("A")]],
  ] as const)("%s says that the page must stay open while the save waits for the connection", async (_, which, instruments, custom) => {
    const UNSENT = "Some answers have not been sent yet. Keep this page open.";
    const reply = slow(closing[which]);
    const data = finished([...instruments], [...custom]);
    const { reads } = open(data);
    // There before it has something to say, or it is not announced.
    const said = screen.getByRole("status");
    expect(said.textContent).toBe("");
    answerAll("3");
    submit();
    expect(said.textContent).toBe("");

    waiting[which] = true;
    reads(data);
    expect(said.textContent).toBe(UNSENT);
    expect(screen.getAllByText(UNSENT)).toHaveLength(1);
    expect(submitButton().textContent).toBe("Submitting...");
    // It comes in under the button, which may be the last thing on the screen.
    expect(closing.scrolledTo.mock.calls).toEqual([[UNSENT]]);

    waiting[which] = false;
    reads(data);
    expect(said.textContent).toBe("");
    await reply.saved();
    expect(thanked()).toBe(true);
  });

  it.each([
    ["SUS", ["sus"], []],
    ["UEQ-S", ["ueq_s"], []],
    ["an own questionnaire", [], [own("A")]],
  ])("the submit button of %s is 44 px high", (_, instruments, custom) => {
    open(finished(instruments, custom));
    answerAll("3");
    expect(submitButton().className.split(" ")).toContain("h-11");
  });
});

describe("the interview", () => {
  const asked = {
    ...noClosingSteps,
    task_results: [],
    templates: {
      instruments: [],
      template_questions: [
        { id: "i1", question_text: "What was hardest?", sort_order: 0 },
        { id: "i2", question_text: "What would you change?", sort_order: 1 },
      ],
    },
  };
  const boxes = () => screen.getAllByRole("textbox") as HTMLTextAreaElement[];
  const press = () => fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  const start = () => {
    session = asked;
    const view = render(<ParticipantLiveView sessionId="s" />);
    boxes().forEach((box, i) => fireEvent.change(box, { target: { value: ` Answer ${i + 1} ` } }));
    return view;
  };
  const failed = "Could not save your answers. Please try again.";

  it("that cannot be saved says so, keeps the text and can be sent again", async () => {
    closing.interview.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("Failed to fetch"));
    start();
    press();
    await waitFor(() => expect(closing.toast.mock.calls.map(([text]) => text)).toEqual([failed]));
    expect(boxes().map((b) => b.value)).toEqual([" Answer 1 ", " Answer 2 "]);
    expect(boxes().some((b) => b.matches(":disabled"))).toBe(false);
    press();
    await waitFor(() => expect(screen.getByText("Thank You!")).toBeTruthy());
    expect(closing.interview.mock.calls.slice(2).map(([sent]) => sent)).toEqual([
      { session_id: "s", question_id: "i1", answer_text: "Answer 1" },
      { session_id: "s", question_id: "i2", answer_text: "Answer 2" },
    ]);
  });

  it("held back by the connection says so, and sends a double press once", async () => {
    let arrive!: () => void;
    closing.interview.mockReturnValueOnce(new Promise<void>((resolve) => (arrive = resolve)));
    const view = start();
    press();
    waiting.interview = true;
    view.rerender(<ParticipantLiveView sessionId="s" />);
    expect(screen.getByRole("status").textContent).not.toBe("");
    expect(boxes().every((b) => b.matches(":disabled"))).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: /Submitting/ }));
    expect(closing.interview).toHaveBeenCalledTimes(1);
    waiting.interview = false;
    await act(async () => arrive());
    await waitFor(() => expect(screen.getByText("Thank You!")).toBeTruthy());
  });
});
