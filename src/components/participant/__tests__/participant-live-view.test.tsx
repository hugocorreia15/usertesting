import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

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

vi.mock("@/hooks/use-participant-sessions", () => ({
  useParticipantLiveSession: () => ({ data: session, isLoading: false }),
  useSubmitParticipantAnswers: () => ({ mutateAsync: submitMutate, isPending: false }),
  useCreateParticipantSusAnswers: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useSubmitInstrumentAnswers: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateParticipantInterviewAnswer: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

vi.mock("@/lib/monitoring", () => ({ setSessionContext: vi.fn() }));

import { ParticipantLiveView } from "../participant-live-view";

afterEach(() => {
  cleanup();
  submitMutate.mockReset();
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
