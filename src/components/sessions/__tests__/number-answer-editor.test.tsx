import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { toast } from "sonner";
import { NumberAnswerEditor } from "../number-answer-editor";
import type { TaskQuestion, TaskQuestionAnswer } from "@/types";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const question: TaskQuestion = {
  id: "q1",
  task_id: "t1",
  sort_order: 1,
  question_text: "Meter 1",
  question_type: "number",
  options: null,
  rating_min: null,
  rating_max: null,
  created_at: "",
  answer_timing: "during",
};
const stored: TaskQuestionAnswer = {
  id: "a1",
  task_result_id: "tr1",
  question_id: "q1",
  answer_text: "1½",
  selected_options: null,
  rating_value: null,
  media_url: null,
  created_at: "",
  number_value: 1.5,
  not_understood: false,
};

type Data = { answer_text: string | null; number_value: number | null; not_understood: boolean };
const setup = (onSave: (d: Data) => Promise<void>, existing: TaskQuestionAnswer | undefined = stored, allow = true) =>
  render(<NumberAnswerEditor question={question} existing={existing} allowNotUnderstood={allow} onSave={onSave as never} />);
const input = () => screen.getByRole("textbox") as HTMLInputElement;
const box = () => screen.getByRole("checkbox");
const type = (v: string) => fireEvent.change(input(), { target: { value: v } });
const blur = () => fireEvent.blur(input());
const defer = () => {
  let resolve!: () => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<void>((res, rej) => ((resolve = res), (reject = rej)));
  return { promise, resolve, reject };
};

describe("NumberAnswerEditor", () => {
  it("saves nothing when a field is only looked at", async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    setup(onSave);
    blur();
    type("1.5");
    blur();
    await act(async () => {});
    expect(onSave).not.toHaveBeenCalled();
  });

  it("saves a changed number with corrected_at and says so", async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    setup(onSave);
    type("2");
    blur();
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Answer saved"));
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ answer_text: "2", number_value: 2, not_understood: false, corrected_at: expect.any(String) }),
    );
  });

  it("saves a cleared field as blank", async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    setup(onSave);
    type("");
    blur();
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(onSave.mock.calls[0][0]).toMatchObject({ answer_text: null, number_value: null, not_understood: false });
  });

  it("shows the message on blur for unreadable text, saves nothing, and has role alert", async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    setup(onSave);
    type("abc");
    blur();
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("Not saved. Enter a number, such as 2, 1.5 or 1½");
    expect(onSave).not.toHaveBeenCalled();
  });

  it("does not leave 'Not saved' beside a number saved after a slow save and an unreadable text", async () => {
    const first = defer();
    const onSave = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValue(undefined);
    setup(onSave);
    type("2");
    blur(); // slow save of 2 is in flight
    type("abc");
    blur(); // checked at once, not in the queue
    expect(screen.getByRole("alert")).toBeTruthy();
    type("3");
    expect(screen.queryByRole("alert")).toBeNull();
    blur();
    await act(async () => first.resolve());
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(2));
    expect(onSave.mock.calls.map((c) => c[0].number_value)).toEqual([2, 3]);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("keeps what was typed after a failed save and retries on the next blur", async () => {
    const onSave = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue(undefined);
    setup(onSave);
    type("2");
    blur();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("The correction was not saved. Try again."));
    expect(input().value).toBe("2");
    blur();
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Answer saved"));
    expect(onSave).toHaveBeenCalledTimes(2);
  });

  it("ticking saves at once and clears the text; a failed tick is retried when the box loses focus", async () => {
    const onSave = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue(undefined);
    setup(onSave);
    fireEvent.click(box());
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(input().value).toBe("");
    expect(box().getAttribute("aria-checked")).toBe("true");
    fireEvent.blur(box());
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(2));
    expect(onSave.mock.calls[1][0]).toMatchObject({ not_understood: true, number_value: null });
  });

  it("unticking restores the number from before the tick and saves it", async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    setup(onSave);
    fireEvent.click(box());
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    fireEvent.click(box());
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(2));
    expect(input().value).toBe("1½");
    expect(onSave.mock.calls[1][0]).toMatchObject({ answer_text: "1½", number_value: 1.5, not_understood: false });
  });

  it("an accidental tick whose save failed, then untick, writes nothing", async () => {
    const onSave = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue(undefined);
    setup(onSave);
    fireEvent.click(box());
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    fireEvent.click(box());
    await act(async () => {});
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(input().value).toBe("1½");
  });

  it("a number and then the box save in that order, and the box wins", async () => {
    const calls: string[] = [];
    const onSave = vi.fn(async (d: Data) => {
      calls.push(d.not_understood ? "missed" : String(d.number_value));
    });
    setup(onSave);
    type("4");
    blur();
    fireEvent.click(box());
    await waitFor(() => expect(calls).toEqual(["4", "missed"]));
  });

  it("offers no checkbox for a number asked at the end", () => {
    setup(vi.fn().mockResolvedValue(undefined), stored, false);
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  it("names the question on the checkbox", () => {
    setup(vi.fn().mockResolvedValue(undefined));
    expect(box().getAttribute("aria-label")).toBe("Didn't catch it: Meter 1");
  });
});
