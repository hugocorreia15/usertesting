import { afterEach, describe, expect, it } from "vitest";
import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import {
  TaskQuestionEditor,
  type TaskQuestionItem,
} from "../task-question-editor";

afterEach(cleanup);

// jsdom lacks what Radix Select asks of the pointer and the scroll container.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;
Element.prototype.hasPointerCapture ??= () => false;
Element.prototype.releasePointerCapture ??= () => {};
Element.prototype.scrollIntoView ??= () => {};

const question = (over: Partial<TaskQuestionItem> = {}): TaskQuestionItem => ({
  key: crypto.randomUUID(),
  question_text: "Meter 1",
  question_type: "number",
  answer_timing: "during",
  options: [],
  rating_min: "1",
  rating_max: "5",
  sort_order: 0,
  ...over,
});

// The editor is controlled, so a test needs something that holds its state.
let latest: TaskQuestionItem[] = [];
function Harness({ initial }: { initial: TaskQuestionItem[] }) {
  const [qs, setQs] = useState(initial);
  latest = qs;
  return <TaskQuestionEditor questions={qs} onChange={setQs} />;
}

const choose = (trigger: HTMLElement, option: string) => {
  fireEvent.keyDown(trigger, { key: "Enter" });
  fireEvent.click(screen.getByRole("option", { name: option }));
};

describe("TaskQuestionEditor timing", () => {
  it("offers When only for a Number question", () => {
    render(<Harness initial={[question({ question_type: "open", answer_timing: "after" })]} />);
    expect(screen.queryByLabelText("When")).toBeNull();
    cleanup();
    render(<Harness initial={[question()]} />);
    expect(screen.getByLabelText("When")).toBeTruthy();
  });

  it("starts a question switched to Number at the end of the task", () => {
    render(<Harness initial={[question({ question_type: "open", answer_timing: "after" })]} />);
    choose(screen.getByLabelText("Question type"), "Number");
    expect(latest[0].question_type).toBe("number");
    expect(latest[0].answer_timing).toBe("after");
  });

  it("lets a Number question be asked during the task", () => {
    render(<Harness initial={[question({ answer_timing: "after" })]} />);
    choose(screen.getByLabelText("When"), "During the task");
    expect(latest[0].answer_timing).toBe("during");
  });

  it("returns to At the end when a during-task question stops being a number", () => {
    // The database refuses "during" on any other type.
    render(<Harness initial={[question()]} />);
    choose(screen.getByLabelText("Question type"), "Open Text");
    expect(latest[0].question_type).toBe("open");
    expect(latest[0].answer_timing).toBe("after");
  });
});

describe("TaskQuestionEditor step fields", () => {
  const add = () => fireEvent.click(screen.getByRole("button", { name: "Add step fields" }));

  it("adds Step 1 to Step 6 as number questions during the task", () => {
    render(<Harness initial={[]} />);
    add();
    expect(latest.map((q) => q.question_text)).toEqual([
      "Step 1", "Step 2", "Step 3", "Step 4", "Step 5", "Step 6",
    ]);
    expect(latest.every((q) => q.question_type === "number" && q.answer_timing === "during")).toBe(true);
    expect(latest.map((q) => q.sort_order)).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it("continues the numbering when pressed again", () => {
    render(<Harness initial={[]} />);
    add();
    fireEvent.change(screen.getByLabelText("How many"), { target: { value: "2" } });
    add();
    expect(latest.slice(6).map((q) => q.question_text)).toEqual(["Step 7", "Step 8"]);
  });

  it("numbers from the highest existing match of the same name, after existing questions", () => {
    render(
      <Harness
        initial={[
          question({ question_text: "Meter 3", sort_order: 0 }),
          question({ question_text: "Meter 1", sort_order: 1 }),
          question({ question_text: "Meter 9 extra", sort_order: 2 }),
        ]}
      />,
    );
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: " Meter " } });
    fireEvent.change(screen.getByLabelText("How many"), { target: { value: "2" } });
    add();
    expect(latest.slice(3).map((q) => q.question_text)).toEqual(["Meter 4", "Meter 5"]);
    expect(latest.slice(0, 3).map((q) => q.question_text)).toEqual(["Meter 3", "Meter 1", "Meter 9 extra"]);
  });

  it.each(["0", "21", ""])("cannot add %s fields", (count) => {
    render(<Harness initial={[]} />);
    fireEvent.change(screen.getByLabelText("How many"), { target: { value: count } });
    const button = screen.getByRole("button", { name: "Add step fields" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(latest).toEqual([]);
  });

  it("cannot add without a name", () => {
    render(<Harness initial={[]} />);
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "   " } });
    expect((screen.getByRole("button", { name: "Add step fields" }) as HTMLButtonElement).disabled).toBe(true);
  });
});
