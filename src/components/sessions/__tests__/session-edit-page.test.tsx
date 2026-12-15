import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ComponentType } from "react";

/**
 * The edit page reads the session again while it is open. Its other fields save
 * when they are left and differ from what is stored, so one that kept showing the
 * old value would write it over the answer that had just arrived.
 */
const page = vi.hoisted(() => ({
  session: null as unknown,
  saveAnswer: vi.fn(),
  saveInterview: vi.fn(),
  saveTask: vi.fn(),
}));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: object) => ({ options, useParams: () => ({ sessionId: "s" }) }),
}));
vi.mock("@/components/layout/page-wrapper", () => ({
  PageWrapper: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
}));
vi.mock("@/components/live/media-capture", () => ({ MediaCapture: () => null }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/hooks/use-sessions", () => ({
  useOpenSession: () => ({ data: page.session, isLoading: false }),
  useUpdateTaskResult: () => ({ mutateAsync: page.saveTask }),
  useUpdateInterviewAnswer: () => ({ mutateAsync: page.saveInterview }),
  useUpdateSession: () => ({ mutateAsync: vi.fn() }),
  useUpsertSusAnswer: () => ({ mutateAsync: vi.fn() }),
  useUpsertTaskQuestionAnswer: () => ({ mutateAsync: page.saveAnswer }),
}));

import { Route } from "@/routes/sessions/$sessionId/edit";

const Page = (Route as unknown as { options: { component: ComponentType } }).options.component;

const question = (id: string, question_type: string, over = {}) => ({
  id, question_type, question_text: id, sort_order: 0, answer_timing: "after", options: null,
  rating_min: 1, rating_max: 5, ...over,
});
const session = (over: {
  answers?: Record<string, unknown>[];
  interview?: string | null;
  task?: Record<string, unknown>;
} = {}) => ({
  user_id: "u",
  templates: { name: "Meters example" },
  participants: { name: "P1" },
  interview_answers: [{ id: "i1", answer_text: over.interview ?? null }],
  sus_answers: [],
  task_results: [
    {
      id: "tr1", session_id: "s", sort_order: 0, completion_status: "success", notes: null, seq_rating: null,
      time_seconds: null, action_count: null,
      during_question_ids: null, ...over.task,
      template_tasks: {
        name: "Read the meters",
        task_questions: [
          question("open", "open"),
          question("rating", "rating"),
          question("choice", "single_choice", { options: ["Yes", "No"] }),
        ],
      },
      task_question_answers: over.answers ?? [],
    },
  ],
});

beforeEach(() => {
  for (const save of [page.saveAnswer, page.saveInterview, page.saveTask]) save.mockResolvedValue(undefined);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function open() {
  page.session = session();
  const { rerender } = render(<Page />);
  fireEvent.click(screen.getByText(/Read the meters/));
  return (next: ReturnType<typeof session>) => {
    page.session = next;
    rerender(<Page />);
  };
}
const answer = (question_id: string, over: object) => ({
  id: `a-${question_id}`, question_id, answer_text: null, selected_options: null, rating_value: null, ...over,
});
/** Notes, the open question and the interview answer, in page order. */
const areas = () => {
  const [notes, openText, interview] = screen
    .getAllByRole("textbox")
    .filter((e) => e.tagName === "TEXTAREA") as HTMLTextAreaElement[];
  return { notes, openText, interview };
};

describe("the edit page when the session is read again", () => {
  it("shows answers that arrived, and leaving their fields writes nothing", async () => {
    const readAgain = open();
    fireEvent.focus(areas().openText);
    readAgain(
      session({
        answers: [
          answer("open", { answer_text: "It was fine" }),
          answer("rating", { rating_value: 4 }),
          answer("choice", { selected_options: ["No"] }),
        ],
        interview: "Nothing to add",
      }),
    );
    expect(areas().openText.value).toBe("It was fine");
    expect(areas().interview.value).toBe("Nothing to add");
    expect(screen.getByRole("radio", { name: "No" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("button", { name: "4" }).getAttribute("data-variant")).toBe("default");
    fireEvent.blur(areas().openText);
    fireEvent.blur(areas().interview);
    await act(async () => {});
    expect(page.saveAnswer).not.toHaveBeenCalled();
    expect(page.saveInterview).not.toHaveBeenCalled();
  });

  it("keeps what is being typed, and saves that", async () => {
    const readAgain = open();
    fireEvent.change(areas().openText, { target: { value: "My note" } });
    readAgain(session({ answers: [answer("open", { answer_text: "It was fine" })] }));
    expect(areas().openText.value).toBe("My note");
    fireEvent.blur(areas().openText);
    await waitFor(() => expect(page.saveAnswer).toHaveBeenCalledTimes(1));
    expect(page.saveAnswer.mock.calls[0][0]).toMatchObject({ question_id: "open", answer_text: "My note" });
    // Saved and read again: the field follows what is stored from here on.
    readAgain(session({ answers: [answer("open", { answer_text: "My note" })] }));
    readAgain(session({ answers: [answer("open", { answer_text: "Changed elsewhere" })] }));
    expect(areas().openText.value).toBe("Changed elsewhere");
  });

  it("saves the task with the stored values, not those from when the page opened", async () => {
    const readAgain = open();
    fireEvent.change(areas().notes, { target: { value: "Stopped twice" } });
    readAgain(session({ task: { seq_rating: 6, time_seconds: 42 } }));
    fireEvent.click(screen.getByRole("button", { name: "Save Task" }));
    await waitFor(() => expect(page.saveTask).toHaveBeenCalled());
    expect(page.saveTask.mock.calls[0][0]).toMatchObject({
      id: "tr1", seq_rating: 6, time_seconds: 42, notes: "Stopped twice",
    });
  });
});
