import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";

/**
 * The numbers asked for while a task runs: the fields and keypad on their own,
 * then the participant's view deciding when to show them. The hook that stores
 * and sends the numbers has its own tests, so here it is replaced.
 */

let session: unknown;
const submitMutate = vi.hoisted(() => vi.fn());
const refreshMock = vi.hoisted(() => vi.fn());
const reloadMock = vi.hoisted(() => vi.fn());
const during = vi.hoisted(() => ({
  hook: vi.fn(),
  setAnswer: vi.fn(),
  flush: vi.fn(),
}));

vi.mock("@/hooks/use-participant-sessions", () => ({
  useParticipantLiveSession: () => ({
    data: session, isLoading: false, refresh: refreshMock, reloadDefinitions: reloadMock,
  }),
  useSubmitParticipantAnswers: () => ({ mutateAsync: submitMutate, isPending: false }),
  useCreateParticipantSusAnswers: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useSubmitInstrumentAnswers: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateParticipantInterviewAnswer: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock("@/hooks/use-during-answers", () => ({
  useDuringAnswers: (input: unknown) => during.hook(input),
}));
vi.mock("@/lib/monitoring", () => ({ setSessionContext: vi.fn() }));

import { DuringTaskFields } from "../during-task-fields";
import { ParticipantLiveView } from "../participant-live-view";
import type { StepValue } from "@/hooks/use-during-answers";
import type { TaskQuestion } from "@/types";

const meter = (n: number, label = `Meter ${n}`): TaskQuestion =>
  ({
    id: `m${n}`,
    task_id: "tt",
    sort_order: n,
    question_text: label,
    question_type: "number",
    options: null,
    rating_min: null,
    rating_max: null,
    created_at: "",
    answer_timing: "during",
  }) as TaskQuestion;

const questions = [meter(1), meter(2), meter(3)];

/** Keeps the numbers in state, as the hook would, and records what it was told. */
function Harness({
  qs = questions,
  initial = {},
  onLeaveField = () => {},
  log = () => {},
}: {
  qs?: TaskQuestion[];
  initial?: Record<string, StepValue>;
  onLeaveField?: () => void;
  log?: (id: string, v: StepValue) => void;
}) {
  const [values, setValues] = useState(initial);
  return (
    <DuringTaskFields
      questions={qs}
      values={values}
      status="saved"
      onLeaveField={onLeaveField}
      onChange={(id, v) => {
        log(id, v);
        setValues((prev) => ({ ...prev, [id]: v }));
      }}
    />
  );
}

const key = (name: string) => screen.getByRole("button", { name });
const field = (n: number) => screen.getByRole("button", { name: new RegExp(`^Meter ${n}:`) });

// jsdom has no layout, so it has no scrollIntoView either.
Element.prototype.scrollIntoView ??= () => {};

beforeEach(() => {
  during.hook.mockReset();
  during.hook.mockReturnValue({
    values: {},
    setAnswer: during.setAnswer,
    flush: during.flush,
    status: "saved",
    hasUnsent: false,
  });
});

afterEach(() => {
  cleanup();
  submitMutate.mockReset();
  reloadMock.mockReset();
  during.setAnswer.mockReset();
  during.flush.mockReset();
  delete document.documentElement.dataset.keypad;
});

const fieldsWith = (over: Partial<React.ComponentProps<typeof DuringTaskFields>> = {}) => (
  <DuringTaskFields
    questions={questions}
    values={{}}
    status="saved"
    onChange={() => {}}
    onLeaveField={() => {}}
    {...over}
  />
);

describe("the fields and the keypad", () => {
  it("keeps the status area the same size in every status, so the keys never move", () => {
    const area = () => screen.getByRole("status").parentElement!.className;
    const { rerender } = render(fieldsWith({ status: "saved" }));
    const saved = area();
    expect(saved).toMatch(/\bh-\[/);
    rerender(fieldsWith({ status: "saving" }));
    expect(area()).toBe(saved);
    rerender(fieldsWith({ status: "offline" }));
    expect(area()).toBe(saved);
  });

  it("makes every key respond to a double tap in the gaps too", () => {
    render(fieldsWith());
    expect(key("5").parentElement!.className).toContain("touch-manipulation");
  });

  it("start with the first empty field selected", () => {
    render(
      <Harness initial={{ m1: { text: "3", notUnderstood: false } }} />,
    );
    expect(field(1).getAttribute("aria-pressed")).toBe("false");
    expect(field(2).getAttribute("aria-pressed")).toBe("true");
  });

  it("add a second digit to the same field", () => {
    render(<Harness />);
    fireEvent.click(key("1"));
    fireEvent.click(key("5"));
    expect(field(1).getAttribute("aria-label")).toBe("Meter 1: 15");
  });

  it("move on only when Next is pressed, telling the sender, and clear the selection on the last field", () => {
    const onLeaveField = vi.fn();
    render(<Harness onLeaveField={onLeaveField} />);
    fireEvent.click(key("Next"));
    expect(onLeaveField).toHaveBeenCalledTimes(1);
    expect(field(2).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(key("Next"));
    fireEvent.click(key("Next"));
    expect(onLeaveField).toHaveBeenCalledTimes(3);
    for (const n of [1, 2, 3]) expect(field(n).getAttribute("aria-pressed")).toBe("false");
    // With nothing selected a key has nowhere to go.
    expect((key("5") as HTMLButtonElement).disabled).toBe(true);
    expect((key("Next") as HTMLButtonElement).disabled).toBe(true);
  });

  it("let a filled field be corrected: a digit replaces it, a fraction is added to it", () => {
    const { unmount } = render(
      <Harness initial={{ m1: { text: "1", notUnderstood: false } }} />,
    );
    fireEvent.click(field(1));
    fireEvent.click(key("one half"));
    expect(field(1).getAttribute("aria-label")).toBe("Meter 1: 1½");
    unmount();

    render(<Harness initial={{ m1: { text: "1½", notUnderstood: false } }} />);
    fireEvent.click(field(1));
    fireEvent.click(key("5"));
    expect(field(1).getAttribute("aria-label")).toBe("Meter 1: 5");
  });

  it("send 'I didn't catch it' without moving on, and a digit afterwards clears it", () => {
    const log = vi.fn();
    render(<Harness log={log} />);
    fireEvent.click(key("I didn't catch it"));
    expect(log).toHaveBeenLastCalledWith("m1", { text: "", notUnderstood: true });
    expect(field(1).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(key("4"));
    expect(log).toHaveBeenLastCalledWith("m1", { text: "4", notUnderstood: false });
  });

  it("name each field by its label and its value, or 'blank'", () => {
    render(<Harness initial={{ m2: { text: "2½", notUnderstood: false } }} />);
    expect(field(1).getAttribute("aria-label")).toBe("Meter 1: blank");
    expect(field(2).getAttribute("aria-label")).toBe("Meter 2: 2½");
  });

  it("mark the selected field with more than colour", () => {
    render(<Harness />);
    // aria-pressed is what a screen reader hears; the ring and the chevron
    // are what someone who cannot tell the colours apart sees. The border
    // keeps its width, so selecting a row moves nothing below it.
    expect(field(1).className).toContain("ring-2");
    expect(field(1).className).not.toContain("border-2");
    expect(field(2).className).not.toContain("border-2");
    expect(field(1).querySelector("svg")?.getAttribute("class")).not.toContain("invisible");
    expect(field(2).querySelector("svg")?.getAttribute("class")).toContain("invisible");
  });

  it("name the delete key", () => {
    render(<Harness />);
    expect(key("Delete")).toBeTruthy();
  });

  it("keep a 200-character label whole, with its value and every key", () => {
    const label = "L".repeat(200);
    render(
      <Harness
        qs={[meter(1, label)]}
        initial={{ m1: { text: "7½", notUnderstood: false } }}
      />,
    );
    const text = screen.getByText(label);
    expect(text.className).not.toMatch(/truncate|line-clamp|text-ellipsis|overflow-hidden/);
    expect(screen.getByText("7½")).toBeTruthy();
    for (const k of ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "one half", "one quarter", "three quarters", "Delete", "I didn't catch it", "Next"]) {
      expect(key(k)).toBeTruthy();
    }
  });

  it("announce only the offline message", () => {
    const { rerender } = render(
      <DuringTaskFields
        questions={questions}
        values={{}}
        status="saving"
        onChange={() => {}}
        onLeaveField={() => {}}
      />,
    );
    expect(screen.getByText("Saving...")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("");
    rerender(
      <DuringTaskFields
        questions={questions}
        values={{}}
        status="offline"
        onChange={() => {}}
        onLeaveField={() => {}}
      />,
    );
    expect(screen.getByRole("status").textContent).toBe(
      "No connection. Your answers are kept on this device.",
    );
  });
});

describe("when a field leaves the task", () => {
  it("clears the selection, so no key writes to a field nobody sees", () => {
    const log = vi.fn();
    const { rerender } = render(<Harness log={log} />);
    fireEvent.click(key("Meter 2: blank"));
    rerender(<Harness log={log} qs={[meter(1), meter(3)]} />);
    expect(screen.queryByRole("button", { name: /^Meter 2/ })).toBeNull();
    expect((key("7") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(key("7"));
    expect(log).not.toHaveBeenCalled();
    // The participant chooses where to go on.
    fireEvent.click(key("Meter 3: blank"));
    fireEvent.click(key("7"));
    expect(log).toHaveBeenCalledWith("m3", { text: "7", notUnderstood: false });
  });

  it("leaves the selection alone when another field goes or a label changes", () => {
    const { rerender } = render(<Harness />);
    fireEvent.click(key("Meter 3: blank"));
    rerender(<Harness qs={[meter(1), meter(3, "Water meter")]} />);
    expect(key("Water meter: blank").getAttribute("aria-pressed")).toBe("true");
  });
});

describe("after the evaluator resets the task", () => {
  const filled = {
    m1: { text: "1", notUnderstood: false },
    m2: { text: "2", notUnderstood: false },
  };

  it("selects the first field once every value has emptied, not on the first render", () => {
    const { rerender } = render(fieldsWith({ values: filled, resetAt: null }));
    // Meters 1 and 2 filled, Meter 3 selected.
    expect(field(3).getAttribute("aria-pressed")).toBe("true");
    // The new reset_at arrives while the old values are still there.
    rerender(fieldsWith({ values: filled, resetAt: "2026-01-01T10:00:00Z" }));
    expect(field(3).getAttribute("aria-pressed")).toBe("true");
    rerender(fieldsWith({ values: {}, resetAt: "2026-01-01T10:00:00Z" }));
    expect(field(1).getAttribute("aria-pressed")).toBe("true");
    expect(field(3).getAttribute("aria-pressed")).toBe("false");
  });

  it("selects the first field when nothing was selected before", () => {
    const all = { ...filled, m3: { text: "3", notUnderstood: false } };
    const { rerender } = render(fieldsWith({ values: all, resetAt: null }));
    for (const n of [1, 2, 3]) expect(field(n).getAttribute("aria-pressed")).toBe("false");
    rerender(fieldsWith({ values: all, resetAt: "r1" }));
    rerender(fieldsWith({ values: {}, resetAt: "r1" }));
    expect(field(1).getAttribute("aria-pressed")).toBe("true");
  });

  it("keeps the selection when a key was pressed since the change", () => {
    const onChange = vi.fn();
    const { rerender } = render(fieldsWith({ values: filled, resetAt: null, onChange }));
    rerender(fieldsWith({ values: filled, resetAt: "r1", onChange }));
    fireEvent.click(key("4"));
    rerender(fieldsWith({ values: {}, resetAt: "r1", onChange }));
    expect(field(3).getAttribute("aria-pressed")).toBe("true");
  });

  it("does not move the selection when the only answer is deleted without a reset", () => {
    const { rerender } = render(
      fieldsWith({ values: { m1: { text: "1", notUnderstood: false } }, resetAt: null }),
    );
    fireEvent.click(field(2));
    rerender(fieldsWith({ values: {}, resetAt: null }));
    expect(field(2).getAttribute("aria-pressed")).toBe("true");
  });
});

// ── The participant's view ──

const during2 = (over: Partial<TaskQuestion> = {}) => ({ ...meter(1), ...over });

const taskResult = (over: Record<string, unknown>) => ({
  id: "tr",
  sort_order: 0,
  seq_rating: null,
  completion_status: null,
  reset_at: null,
  task_question_answers: [],
  template_tasks: { id: "tt", name: "Read the meters", description: "Line one\nLine two", task_questions: [meter(1), meter(2)] },
  ...over,
});

const inProgress = (task_results: unknown[], over: Record<string, unknown> = {}) => ({
  id: "s",
  status: "in_progress",
  user_id: "u",
  join_code: "abc",
  template_id: "t",
  current_task_index: 0,
  instrument_answers: [],
  interview_answers: [],
  sus_answers: [],
  templates: { instruments: [], template_questions: [] },
  task_results,
  ...over,
});

describe("when the participant's view shows the fields", () => {
  it("shows them while the evaluator's task runs and has during-task questions", () => {
    session = inProgress([taskResult({})]);
    render(<ParticipantLiveView sessionId="s" />);
    expect(screen.getByRole("button", { name: /^Meter 1:/ })).toBeTruthy();
    expect(screen.getByText("Read the meters")).toBeTruthy();
    expect(during.hook).toHaveBeenLastCalledWith(
      expect.objectContaining({ activeTaskResultId: "tr" }),
    );
  });

  it("shows an earlier closed task's unanswered form first, not the fields", () => {
    session = inProgress(
      [
        taskResult({
          id: "tr0",
          sort_order: 0,
          completion_status: "success",
          template_tasks: {
            id: "t0", name: "Earlier", description: null,
            task_questions: [{ id: "q0", question_text: "How was it?", question_type: "open", sort_order: 0, answer_timing: "after" }],
          },
        }),
        taskResult({ id: "tr1", sort_order: 1 }),
      ],
      { current_task_index: 1 },
    );
    render(<ParticipantLiveView sessionId="s" />);
    expect(screen.getByText("How was it?")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Meter 1:/ })).toBeNull();
    expect(during.hook).toHaveBeenLastCalledWith(
      expect.objectContaining({ activeTaskResultId: null }),
    );
  });

  it("does not show them once the task is closed", () => {
    session = inProgress([
      taskResult({
        completion_status: "success",
        template_tasks: { id: "tt", name: "Read the meters", description: null, task_questions: [meter(1), meter(2)] },
      }),
    ]);
    render(<ParticipantLiveView sessionId="s" />);
    expect(screen.queryByRole("button", { name: /^Meter 1:/ })).toBeNull();
  });

  it("keeps today's waiting text when the task has no during-task questions", () => {
    session = inProgress([
      taskResult({
        template_tasks: { id: "tt", name: "Read the meters", description: null, task_questions: [] },
      }),
    ]);
    render(<ParticipantLiveView sessionId="s" />);
    expect(screen.getByText(/Work through this task/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Next" })).toBeNull();
  });

  it("has the fields read again when the hook finds that one is gone", () => {
    session = inProgress([taskResult({})]);
    render(<ParticipantLiveView sessionId="s" />);
    const { onQuestionGone } = during.hook.mock.lastCall![0] as { onQuestionGone: () => void };
    expect(reloadMock).not.toHaveBeenCalled();
    onQuestionGone();
    expect(reloadMock).toHaveBeenCalledTimes(1);
  });

  it("hands the live session's refresh to the hook that sends the numbers", () => {
    session = inProgress([taskResult({})]);
    render(<ParticipantLiveView sessionId="s" />);
    expect(during.hook).toHaveBeenLastCalledWith(
      expect.objectContaining({ refresh: refreshMock }),
    );
  });

  it("takes them away when the task closes, and brings the end form", () => {
    session = inProgress([taskResult({})]);
    const { rerender } = render(<ParticipantLiveView sessionId="s" />);
    expect(screen.getByRole("button", { name: /^Meter 1:/ })).toBeTruthy();
    expect(document.documentElement.dataset.keypad).toBe("on");
    session = inProgress([
      taskResult({
        completion_status: "success",
        template_tasks: {
          id: "tt", name: "Read the meters", description: null,
          task_questions: [meter(1), { ...meter(2), id: "e1", question_text: "How did it go?", question_type: "open", answer_timing: "after" }],
        },
      }),
    ]);
    rerender(<ParticipantLiveView sessionId="s" />);
    expect(screen.queryByRole("button", { name: /^Meter 1:/ })).toBeNull();
    expect(screen.getByText("How did it go?")).toBeTruthy();
    expect(document.documentElement.dataset.keypad).toBeUndefined();
  });

  it("starts a new task at its own first empty field", () => {
    const taskB = {
      id: "trB", sort_order: 1, completion_status: null,
      template_tasks: {
        id: "tB", name: "Second", description: null,
        task_questions: [{ ...meter(1), id: "b1", question_text: "Dial 1" }, { ...meter(2), id: "b2", question_text: "Dial 2" }],
      },
    };
    const doneA = taskResult({ completion_status: "success", template_tasks: { id: "tt", name: "Read the meters", description: null, task_questions: [meter(1), meter(2)] }, task_question_answers: [{ question_id: "m1" }, { question_id: "m2" }] });
    session = inProgress([taskResult({}), taskResult(taskB)]);
    during.hook.mockReturnValue({ values: {}, setAnswer: during.setAnswer, flush: during.flush, status: "saved", hasUnsent: false });
    const { rerender } = render(<ParticipantLiveView sessionId="s" />);
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByRole("button", { name: /^Meter 2:/ }).getAttribute("aria-pressed")).toBe("true");
    session = inProgress([doneA, taskResult(taskB)], { current_task_index: 1 });
    rerender(<ParticipantLiveView sessionId="s" />);
    expect(screen.getByRole("button", { name: /^Dial 1:/ }).getAttribute("aria-pressed")).toBe("true");
  });

  it("tells the join page, and moves the cookie banner, only while they show", () => {
    session = inProgress([taskResult({})]);
    const shown = vi.fn();
    const { unmount } = render(<ParticipantLiveView sessionId="s" onDuringFieldsShown={shown} />);
    expect(shown).toHaveBeenLastCalledWith(true);
    expect(document.documentElement.dataset.keypad).toBe("on");
    unmount();
    expect(document.documentElement.dataset.keypad).toBeUndefined();
    expect(shown).toHaveBeenLastCalledWith(false);
  });
});

describe("answers still unsent when the fields are gone", () => {
  const unsent = {
    values: {},
    setAnswer: vi.fn(),
    flush: vi.fn(),
    status: "saving" as const,
    hasUnsent: true,
  };

  it("are announced on the screen that follows", () => {
    during.hook.mockReturnValue(unsent);
    session = inProgress([
      taskResult({
        completion_status: "success",
        template_tasks: {
          id: "tt", name: "Read the meters", description: null,
          task_questions: [{ id: "q0", question_text: "How was it?", question_type: "open", sort_order: 0, answer_timing: "after" }],
        },
      }),
    ]);
    render(<ParticipantLiveView sessionId="s" />);
    expect(screen.getByText("How was it?")).toBeTruthy();
    const notice = screen.getByText("Some answers have not been sent yet. Keep this page open.");
    expect(notice).toBeTruthy();
    // After the form, so it appearing or going away moves nothing above it.
    const form = screen.getByText("How was it?");
    expect(form.compareDocumentPosition(notice) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("are announced on the interview and on a questionnaire", () => {
    during.hook.mockReturnValue(unsent);
    const closed = taskResult({
      completion_status: "success",
      template_tasks: { id: "tt", name: "Read the meters", description: null, task_questions: [meter(1)] },
    });
    session = {
      ...inProgress([closed]),
      status: "completed",
      templates: { instruments: [], template_questions: [{ id: "i1", question_text: "Any last thoughts?", sort_order: 0 }] },
    };
    const { rerender } = render(<ParticipantLiveView sessionId="s" />);
    expect(screen.getByText(/Any last thoughts\?/)).toBeTruthy();
    expect(screen.getByText(/have not been sent yet/)).toBeTruthy();

    session = {
      ...inProgress([closed]),
      status: "completed",
      templates: { instruments: ["sus"], template_questions: [] },
    };
    rerender(<ParticipantLiveView sessionId="s" />);
    expect(screen.queryByText(/Any last thoughts\?/)).toBeNull();
    expect(screen.getByText(/have not been sent yet/)).toBeTruthy();
  });

  it("hold the thank-you back on the last step", () => {
    during.hook.mockReturnValue(unsent);
    session = {
      ...inProgress([
        taskResult({
          completion_status: "success",
          template_tasks: { id: "tt", name: "Read the meters", description: null, task_questions: [meter(1)] },
        }),
      ]),
      status: "completed",
    };
    render(<ParticipantLiveView sessionId="s" />);
    expect(screen.getByText("Sending your last answers...")).toBeTruthy();
    // Someone offline needs to know to keep the page open.
    expect(screen.getByText("Some answers have not been sent yet. Keep this page open.")).toBeTruthy();
    expect(screen.queryByText("Thank You!")).toBeNull();
  });

  it("let the thank-you through once everything is sent", () => {
    session = {
      ...inProgress([
        taskResult({
          completion_status: "success",
          template_tasks: { id: "tt", name: "Read the meters", description: null, task_questions: [meter(1)] },
        }),
      ]),
      status: "completed",
    };
    render(<ParticipantLiveView sessionId="s" />);
    expect(screen.getByText("Thank You!")).toBeTruthy();
    expect(screen.queryByText(/have not been sent/)).toBeNull();
  });
});

describe("a number question at the end of the task", () => {
  const endTask = (over: Record<string, unknown> = {}) =>
    taskResult({
      completion_status: "success",
      template_tasks: {
        id: "tt", name: "Read the meters", description: null,
        task_questions: [{ ...during2({ id: "n1", question_text: "How many?", answer_timing: "after" }) }],
      },
      ...over,
    });

  it("opens the keypad under the field, without 'I didn't catch it', and submits the number", async () => {
    session = inProgress([endTask()]);
    submitMutate.mockResolvedValue(undefined);
    render(<ParticipantLiveView sessionId="s" />);
    expect(screen.queryByRole("button", { name: "5" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "How many?: blank" }));
    expect(screen.queryByRole("button", { name: "I didn't catch it" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "1" }));
    fireEvent.click(screen.getByRole("button", { name: "one half" }));
    fireEvent.click(screen.getByRole("button", { name: "Submit Answers" }));

    await waitFor(() => expect(submitMutate).toHaveBeenCalled());
    expect(submitMutate.mock.calls[0][0].answers).toEqual([
      expect.objectContaining({ question_id: "n1", answer_text: "1½", number_value: 1.5 }),
    ]);
  });

  it("keeps what was typed when the questions are read again, and submits only those on screen", async () => {
    // An answer sent late can find its field gone while this form is open.
    const open = (id: string, text: string, n: number) => ({
      ...meter(n), id, question_text: text, question_type: "open", answer_timing: "after",
    });
    const form = (...task_questions: unknown[]) =>
      inProgress([
        endTask({ template_tasks: { id: "tt", name: "Read the meters", description: null, task_questions } }),
      ]);
    submitMutate.mockResolvedValue(undefined);
    session = form(open("e1", "How did it go?", 1), open("e2", "Removed later", 2));
    const { rerender } = render(<ParticipantLiveView sessionId="s" />);
    fireEvent.change(screen.getAllByRole("textbox")[0], { target: { value: "Fine" } });
    session = form(open("e1", "How did it go?", 1), open("e3", "Added later", 3));
    rerender(<ParticipantLiveView sessionId="s" />);
    const boxes = screen.getAllByRole("textbox") as HTMLTextAreaElement[];
    expect(boxes.map((b) => b.value)).toEqual(["Fine", ""]);
    fireEvent.change(boxes[1], { target: { value: "Nothing" } });
    fireEvent.click(screen.getByRole("button", { name: "Submit Answers" }));
    await waitFor(() => expect(submitMutate).toHaveBeenCalled());
    expect(submitMutate.mock.calls[0][0].answers).toEqual([
      { question_id: "e1", answer_text: "Fine" },
      { question_id: "e3", answer_text: "Nothing" },
    ]);
  });

  it("submits nulls when left empty", async () => {
    session = inProgress([endTask()]);
    submitMutate.mockResolvedValue(undefined);
    render(<ParticipantLiveView sessionId="s" />);
    fireEvent.click(screen.getByRole("button", { name: "Submit Answers" }));
    await waitFor(() => expect(submitMutate).toHaveBeenCalled());
    expect(submitMutate.mock.calls[0][0].answers[0]).toMatchObject({
      question_id: "n1",
      answer_text: null,
      number_value: null,
    });
  });

  it("asks again after the evaluator resets the task and closes it a second time", async () => {
    session = inProgress([endTask({ reset_at: null })]);
    submitMutate.mockResolvedValue(undefined);
    const { rerender } = render(<ParticipantLiveView sessionId="s" />);
    fireEvent.click(screen.getByRole("button", { name: "Submit Answers" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Submit Answers" })).toBeNull());

    // Both the reset and the new close happened between two polls, so the task
    // was never seen open: only the reset time differs.
    session = inProgress([endTask({ reset_at: "2026-01-01T10:00:00Z" })]);
    rerender(<ParticipantLiveView sessionId="s" />);
    expect(screen.getByRole("button", { name: "Submit Answers" })).toBeTruthy();
  });
});
