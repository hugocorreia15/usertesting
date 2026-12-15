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
  saveSus: vi.fn(),
}));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: object) => ({ options, useParams: () => ({ sessionId: "s" }) }),
}));
vi.mock("@/components/layout/page-wrapper", () => ({
  PageWrapper: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
}));
vi.mock("@/components/live/media-capture", () => ({ MediaCapture: () => null }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
// The real one opens a layer that jsdom cannot lay out.
vi.mock("@/components/ui/select", () => {
  const Part = ({ children }: { children?: React.ReactNode }) => <>{children}</>;
  return {
    Select: ({ value, onValueChange, children }: { value: string; onValueChange: (v: string) => void; children: React.ReactNode }) => (
      <select value={value} onChange={(e) => onValueChange(e.target.value)}>
        <option value="" />
        {children}
      </select>
    ),
    SelectTrigger: () => null,
    SelectValue: () => null,
    SelectContent: Part,
    SelectItem: ({ value, children }: { value: string; children: React.ReactNode }) => <option value={value}>{children}</option>,
  };
});
vi.mock("@/hooks/use-sessions", () => ({
  useOpenSession: () => ({ data: page.session, isLoading: false }),
  useUpdateTaskResult: () => ({ mutateAsync: page.saveTask }),
  useUpdateInterviewAnswer: () => ({ mutateAsync: page.saveInterview }),
  useUpdateSession: () => ({ mutateAsync: vi.fn() }),
  useUpsertSusAnswer: () => ({ mutateAsync: page.saveSus }),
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
  sus?: number;
} = {}) => ({
  user_id: "u",
  templates: { name: "Meters example" },
  participants: { name: "P1" },
  interview_answers: [{ id: "i1", answer_text: over.interview ?? null }],
  sus_answers: over.sus ? [{ question_number: 1, score: over.sus }] : [],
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
  for (const save of [page.saveAnswer, page.saveInterview, page.saveTask, page.saveSus]) save.mockResolvedValue(undefined);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function open(first = session()) {
  page.session = first;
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

const settle = () => act(async () => {});
const change = (el: Element, value: string) => fireEvent.change(el, { target: { value } });

/** The two kinds of text that are saved when the field is left. */
const texts = [
  {
    name: "an open question",
    field: () => areas().openText,
    read: (text: string | null) => session({ answers: text === null ? [] : [answer("open", { answer_text: text })] }),
    saved: () => page.saveAnswer.mock.calls.map((c) => c[0].answer_text),
  },
  {
    name: "an interview answer",
    field: () => areas().interview,
    read: (text: string | null) => session({ interview: text }),
    saved: () => page.saveInterview.mock.calls.map((c) => c[0].answer_text),
  },
];

describe.each(texts)("undoing an edit of $name", ({ field, read, saved }) => {
  it("typed and deleted around an arrival: the arrived text stays and shows", async () => {
    const readAgain = open();
    change(field(), "My note");
    readAgain(read("It was fine"));
    expect(field().value).toBe("My note");
    change(field(), "");
    fireEvent.blur(field());
    await settle();
    expect(saved()).toEqual([]);
    expect(field().value).toBe("It was fine");
  });

  it("changed and put back over a stored text: the same", async () => {
    const readAgain = open(read("Fine"));
    change(field(), "Fine, I think");
    change(field(), "Fine");
    readAgain(read("It was hard"));
    fireEvent.blur(field());
    await settle();
    expect(saved()).toEqual([]);
    expect(field().value).toBe("It was hard");
  });

  it("deleted after its save, left after the save is read back: the undo is saved", async () => {
    const readAgain = open();
    change(field(), "My note");
    fireEvent.blur(field());
    await settle();
    change(field(), "");
    readAgain(read("My note"));
    expect(field().value).toBe("");
    fireEvent.blur(field());
    await settle();
    expect(saved()).toEqual(["My note", ""]);
    readAgain(read(""));
    expect(field().value).toBe("");
  });

  it("deleted after its save, left before the save is read back: the undo is saved", async () => {
    const readAgain = open();
    change(field(), "My note");
    fireEvent.blur(field());
    await settle();
    change(field(), "");
    fireEvent.blur(field());
    await settle();
    expect(saved()).toEqual(["My note", ""]);
    readAgain(read("My note")); // a read from between the two saves
    expect(field().value).toBe("");
    readAgain(read(""));
    expect(field().value).toBe("");
  });

  it("deleted while its save is on its way: the undo goes out after it", async () => {
    let done!: () => void;
    const first = new Promise<void>((resolve) => (done = resolve));
    page.saveAnswer.mockReturnValueOnce(first);
    page.saveInterview.mockReturnValueOnce(first);
    const readAgain = open();
    change(field(), "My note");
    fireEvent.blur(field());
    await settle();
    change(field(), "");
    fireEvent.blur(field());
    await settle();
    // Two at once could reach the database in either order.
    expect(saved()).toEqual(["My note"]);
    readAgain(read("My note"));
    await act(async () => done());
    await settle();
    expect(saved()).toEqual(["My note", ""]);
    expect(field().value).toBe("");
  });

  it("looked at after its save, before and after another evaluator's text: nothing is saved", async () => {
    const readAgain = open();
    change(field(), "My note");
    fireEvent.blur(field());
    await settle();
    fireEvent.blur(field());
    await settle();
    expect(field().value).toBe("My note");
    readAgain(read("Changed elsewhere"));
    expect(field().value).toBe("Changed elsewhere");
    fireEvent.blur(field());
    await settle();
    expect(saved()).toEqual(["My note"]);
  });
});

describe("fields that are saved at once", () => {
  it("a rating put back before its save is read back is saved, and stays on the screen", async () => {
    const readAgain = open(session({ answers: [answer("rating", { rating_value: 3 })] }));
    const shown = () => ["3", "4"].filter((n) => screen.getByRole("button", { name: n }).getAttribute("data-variant") === "default");
    fireEvent.click(screen.getByRole("button", { name: "4" }));
    await settle();
    fireEvent.click(screen.getByRole("button", { name: "3" }));
    await settle();
    expect(page.saveAnswer.mock.calls.map((c) => c[0].rating_value)).toEqual([4, 3]);
    readAgain(session({ answers: [answer("rating", { rating_value: 4 })] }));
    expect(shown()).toEqual(["3"]);
  });

  it("a SUS score put back before its save is read back is saved, and stays on the screen", async () => {
    const readAgain = open(session({ sus: 3 }));
    const score = () => screen.getAllByRole("combobox").slice(-10)[0] as HTMLSelectElement;
    change(score(), "4");
    await settle();
    change(score(), "3");
    await settle();
    expect(page.saveSus.mock.calls.map((c) => c[0].score)).toEqual([4, 3]);
    readAgain(session({ sus: 4 }));
    expect(score().value).toBe("3");
    readAgain(session({ sus: 5 }));
    expect(score().value).toBe("5");
  });
});

describe("fields that wait for Save Task", () => {
  const status = () => screen.getAllByRole("combobox")[0] as HTMLSelectElement;
  const time = () => screen.getAllByRole("spinbutton")[0] as HTMLInputElement;
  const save = async () => {
    fireEvent.click(screen.getByRole("button", { name: "Save Task" }));
    await settle();
    return page.saveTask.mock.calls.slice(-1)[0][0];
  };

  it.each([true, false])("a value put back does not go over the one that arrived (field left first: %s)", async (left) => {
    const readAgain = open();
    change(time(), "42");
    change(areas().notes, "x");
    readAgain(session({ task: { time_seconds: 50, notes: "Stopped twice", completion_status: "partial" } }));
    change(time(), "");
    change(areas().notes, "");
    if (left) {
      fireEvent.blur(time());
      fireEvent.blur(areas().notes);
      expect(time().value).toBe("50");
      expect(areas().notes.value).toBe("Stopped twice");
    }
    expect(await save()).toMatchObject({ time_seconds: 50, notes: "Stopped twice", completion_status: "partial" });
  });

  it("a status put back shows the one that arrived", () => {
    const readAgain = open();
    change(status(), "failure");
    readAgain(session({ task: { completion_status: "partial" } }));
    expect(status().value).toBe("failure");
    change(status(), "success");
    expect(status().value).toBe("partial");
  });

  it("a value put back after it was saved is saved again, and does not return", async () => {
    const readAgain = open();
    change(time(), "42");
    change(status(), "failure");
    expect(await save()).toMatchObject({ time_seconds: 42, completion_status: "failure" });
    change(time(), "");
    fireEvent.blur(time());
    change(status(), "success");
    readAgain(session({ task: { time_seconds: 42, completion_status: "failure" } }));
    expect(time().value).toBe("");
    expect(status().value).toBe("success");
    expect(await save()).toMatchObject({ time_seconds: null, completion_status: "success" });
  });

  it("a failed save keeps what was typed, and the next one sends it", async () => {
    page.saveTask.mockRejectedValueOnce(new Error("offline"));
    const readAgain = open();
    change(time(), "42");
    await save();
    readAgain(session({ task: { time_seconds: 50 } }));
    expect(time().value).toBe("42");
    expect(await save()).toMatchObject({ time_seconds: 42 });
    expect(page.saveTask).toHaveBeenCalledTimes(2);
  });
});
