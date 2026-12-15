import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { DuringAnswersPanel } from "../during-answers-panel";
import type { TaskQuestion, TaskQuestionAnswer } from "@/types";

afterEach(cleanup);

function q(id: string, n: number): TaskQuestion {
  return {
    id,
    task_id: "t",
    sort_order: n,
    question_text: `Meter ${n}`,
    question_type: "number",
    options: null,
    rating_min: null,
    rating_max: null,
    created_at: "",
    answer_timing: "during",
  };
}

function a(question_id: string, extra: Partial<TaskQuestionAnswer>): TaskQuestionAnswer {
  return {
    id: `a-${question_id}`,
    task_result_id: "r",
    question_id,
    answer_text: null,
    selected_options: null,
    rating_value: null,
    media_url: null,
    created_at: "",
    ...extra,
  };
}

const questions = [q("q1", 1), q("q2", 2), q("q3", 3), q("q4", 4)];

describe("DuringAnswersPanel", () => {
  it("shows each number, a missed one and a blank, with a count", () => {
    render(
      <DuringAnswersPanel
        questions={questions}
        answers={[
          a("q1", { answer_text: "1½", number_value: 1.5 }),
          a("q2", { number_value: 0 }),
          a("q3", { not_understood: true }),
          a("q4", { answer_text: null, number_value: null }),
        ]}
        notOnScreen={false}
      />,
    );
    expect(screen.getByText("Answers during the task")).toBeTruthy();
    expect(screen.getByText("1½")).toBeTruthy();
    expect(screen.getByText("0")).toBeTruthy();
    expect(screen.getByText("Didn't catch it")).toBeTruthy();
    expect(screen.getByText("—")).toBeTruthy();
    expect(screen.getByText("Blank")).toBeTruthy();
    expect(screen.getByText("3 of 4")).toBeTruthy();
  });

  it("treats a field with no row as blank", () => {
    render(<DuringAnswersPanel questions={questions} answers={[]} notOnScreen={false} />);
    expect(screen.getAllByText("—")).toHaveLength(4);
    expect(screen.getByText("0 of 4")).toBeTruthy();
  });

  it("says the fields are not on the participant's screen yet", () => {
    render(<DuringAnswersPanel questions={questions} answers={[]} notOnScreen />);
    expect(screen.getByText("Not on the participant's screen yet")).toBeTruthy();
  });

  it("does not announce numbers as they arrive", () => {
    const { container } = render(
      <DuringAnswersPanel questions={questions} answers={[a("q1", { number_value: 2 })]} notOnScreen={false} />,
    );
    expect(container.querySelector("[aria-live]")).toBeNull();
  });

  it("does not call unknown answers blank while they load, or after a failed load", () => {
    const { rerender } = render(
      <DuringAnswersPanel questions={questions} answers={undefined} notOnScreen={false} />,
    );
    expect(screen.getByText("Loading answers")).toBeTruthy();
    expect(screen.queryByText("Blank")).toBeNull();
    expect(screen.queryByText(/ of 4/)).toBeNull();
    rerender(<DuringAnswersPanel questions={questions} answers={undefined} failed notOnScreen={false} />);
    expect(screen.getByText("Could not load the answers")).toBeTruthy();
    expect(screen.queryByText("Blank")).toBeNull();
  });

  it("keeps showing the last answers when a later load fails", () => {
    render(
      <DuringAnswersPanel questions={questions} answers={[a("q1", { number_value: 2 })]} failed notOnScreen={false} />,
    );
    expect(screen.getByText("2")).toBeTruthy();
    expect(screen.getByText("1 of 4")).toBeTruthy();
  });

  it("gives a cut-off question text its full text as a title", () => {
    render(<DuringAnswersPanel questions={questions} answers={[]} notOnScreen={false} />);
    expect(screen.getByTitle("Meter 1")).toBeTruthy();
  });
});
