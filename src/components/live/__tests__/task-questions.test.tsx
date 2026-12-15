import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

vi.mock("@/components/live/media-capture", () => ({ MediaCapture: () => null }));

import { TaskQuestionsDialog } from "../task-questions";
import type { TaskQuestion } from "@/types";

afterEach(cleanup);

function q(id: string, n: number, extra: Partial<TaskQuestion> = {}): TaskQuestion {
  return {
    id,
    task_id: "t",
    sort_order: n,
    question_text: `Question ${id}`,
    question_type: "open",
    options: null,
    rating_min: null,
    rating_max: null,
    created_at: "",
    answer_timing: "after",
    ...extra,
  };
}

const during = (id: string, n: number) => q(id, n, { question_type: "number", answer_timing: "during" });

function setup(questions: TaskQuestion[], taskResultId = "r1", saving = false) {
  const onSubmit = vi.fn();
  const view = render(
    <TaskQuestionsDialog open questions={questions} storagePath="p" taskResultId={taskResultId} saving={saving} onSubmit={onSubmit} />,
  );
  const again = (next: TaskQuestion[], id: string, busy = false) =>
    view.rerender(
      <TaskQuestionsDialog open questions={next} storagePath="p" taskResultId={id} saving={busy} onSubmit={onSubmit} />,
    );
  return { onSubmit, again };
}

describe("TaskQuestionsDialog", () => {
  it("asks a second task's questions after a first task's, and submits them", () => {
    const { onSubmit, again } = setup([q("a1", 1)], "r1");
    fireEvent.change(screen.getByPlaceholderText("Your answer..."), { target: { value: "first" } });
    fireEvent.click(screen.getByText("Continue"));
    expect(onSubmit.mock.calls[0][0]).toEqual([expect.objectContaining({ question_id: "a1", answer_text: "first" })]);

    again([q("b1", 1), q("b2", 2)], "r2");
    const boxes = screen.getAllByPlaceholderText("Your answer...");
    expect(boxes).toHaveLength(2);
    fireEvent.change(boxes[0], { target: { value: "second" } });
    fireEvent.click(screen.getByText("Continue"));
    const sent = onSubmit.mock.calls[1][0];
    expect(sent.map((a: { question_id: string }) => a.question_id)).toEqual(["b1", "b2"]);
    expect(sent[0].answer_text).toBe("second");
  });

  it("puts during-task fields first under their own heading", () => {
    setup([q("a1", 1), during("d1", 5)]);
    const heading = screen.getByText("During the task");
    const field = screen.getByLabelText("Question d1");
    const after = screen.getByPlaceholderText("Your answer...");
    expect(heading.compareDocumentPosition(field) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(field.compareDocumentPosition(after) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("does not submit a blank during-task field", () => {
    const { onSubmit } = setup([q("a1", 1), during("d1", 5), during("d2", 6)]);
    fireEvent.change(screen.getByLabelText("Question d1"), { target: { value: "1,5" } });
    fireEvent.click(screen.getByText("Continue"));
    const sent = onSubmit.mock.calls[0][0] as { question_id: string; number_value?: number | null; answer_text?: string }[];
    expect(sent.map((a) => a.question_id)).toEqual(["d1", "a1"]);
    expect(sent[0]).toEqual({ question_id: "d1", number_value: 1.5, answer_text: "1½", not_understood: false });
    expect(sent[0]).not.toHaveProperty("first_answered_at");
  });

  it("submits 0 as an answer", () => {
    const { onSubmit } = setup([during("d1", 1)]);
    fireEvent.change(screen.getByLabelText("Question d1"), { target: { value: "0" } });
    fireEvent.click(screen.getByText("Continue"));
    expect(onSubmit.mock.calls[0][0]).toEqual([expect.objectContaining({ number_value: 0 })]);
  });

  it("makes 'Didn't catch it' and a number exclude each other", () => {
    const { onSubmit } = setup([during("d1", 1)]);
    const input = screen.getByLabelText("Question d1") as HTMLInputElement;
    expect(input.getAttribute("inputmode")).toBe("decimal");
    expect(input.placeholder).toBe("Number");
    fireEvent.change(input, { target: { value: "2" } });
    fireEvent.click(screen.getByLabelText("Didn't catch it"));
    expect(input.value).toBe("");
    fireEvent.change(input, { target: { value: "3" } });
    expect((screen.getByLabelText("Didn't catch it") as HTMLElement).getAttribute("data-state")).toBe("unchecked");
    fireEvent.click(screen.getByLabelText("Didn't catch it"));
    fireEvent.click(screen.getByText("Continue"));
    expect(onSubmit.mock.calls[0][0]).toEqual([
      { question_id: "d1", answer_text: null, number_value: null, not_understood: true },
    ]);
  });

  it("explains text that is not a number and disables Continue", () => {
    setup([during("d1", 1)]);
    fireEvent.change(screen.getByLabelText("Question d1"), { target: { value: "abc" } });
    expect(screen.getByText("Enter a number, such as 2, 1.5 or 1½")).toBeTruthy();
    expect((screen.getByText("Continue") as HTMLButtonElement).disabled).toBe(true);
  });

  it("sends a blank number question at the end with nulls", () => {
    const { onSubmit } = setup([q("n1", 1, { question_type: "number" })]);
    expect(screen.queryByLabelText("Didn't catch it")).toBeNull();
    fireEvent.click(screen.getByText("Continue"));
    expect(onSubmit.mock.calls[0][0]).toEqual([
      { question_id: "n1", answer_text: null, number_value: null, not_understood: false },
    ]);
  });

  it("clears an earlier number when the answer changes to 'didn't catch it', and back", () => {
    const { onSubmit } = setup([during("d1", 1)]);
    fireEvent.click(screen.getByLabelText("Didn't catch it"));
    fireEvent.click(screen.getByText("Continue"));
    fireEvent.click(screen.getByLabelText("Didn't catch it"));
    fireEvent.change(screen.getByLabelText("Question d1"), { target: { value: "2" } });
    fireEvent.click(screen.getByText("Continue"));
    expect(onSubmit.mock.calls[1][0][0]).toEqual({ question_id: "d1", answer_text: "2", number_value: 2, not_understood: false });
  });

  it("disables Continue while saving", () => {
    setup([q("a1", 1)], "r1", true);
    expect((screen.getByText("Continue") as HTMLButtonElement).disabled).toBe(true);
  });

  it("copes with a question added to the task after the form was made", () => {
    const { onSubmit, again } = setup([q("a1", 1)], "r1");
    again([q("a1", 1), q("a2", 2), during("d9", 3)], "r1");
    fireEvent.change(screen.getAllByPlaceholderText("Your answer...")[1], { target: { value: "x" } });
    fireEvent.change(screen.getByLabelText("Question d9"), { target: { value: "1" } });
    fireEvent.click(screen.getByText("Continue"));
    const sent = onSubmit.mock.calls[0][0] as { question_id: string }[];
    expect(sent.map((a) => a.question_id)).toEqual(["d9", "a1", "a2"]);
  });
});
