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

  it("is not unsaved when a later save worked and an earlier one failed", async () => {
    const first = defer();
    const onUnsaved = vi.fn();
    const onSave = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValue(undefined);
    render(<NumberAnswerEditor question={question} existing={stored} onSave={onSave} onUnsaved={onUnsaved} />);
    type("2");
    expect(onUnsaved.mock.lastCall?.[1]).toBe(true);
    blur();
    type("3");
    blur();
    await act(async () => first.reject(new Error("offline")));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(onUnsaved.mock.lastCall?.[1]).toBe(false);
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

describe("an answer that arrives while the page is open", () => {
  const arrived = (text: string, value: number): TaskQuestionAnswer => ({
    ...stored, answer_text: text, number_value: value,
  });
  const missedAnswer: TaskQuestionAnswer = {
    ...stored, answer_text: null, number_value: null, not_understood: true,
  };
  /** The editor with a stored answer that the page can read again. */
  function open(onSave: (d: Data) => Promise<void>, first?: TaskQuestionAnswer) {
    const el = (existing?: TaskQuestionAnswer) => (
      <NumberAnswerEditor question={question} existing={existing} allowNotUnderstood onSave={onSave as never} />
    );
    const { rerender } = render(el(first));
    return (next?: TaskQuestionAnswer) => rerender(el(next));
  }
  const ok = () => vi.fn<(d: Data) => Promise<void>>().mockResolvedValue(undefined);
  const settle = () => act(async () => {});

  it("shows in an untouched field, and leaving the field is not a correction", async () => {
    const onSave = ok();
    const arrive = open(onSave);
    fireEvent.focus(input());
    arrive(arrived("7", 7));
    expect(input().value).toBe("7");
    blur();
    await settle();
    expect(onSave).not.toHaveBeenCalled();
    // And the next one, also when the first was looked at.
    arrive(missedAnswer);
    expect(box().getAttribute("aria-checked")).toBe("true");
    expect(input().value).toBe("");
    fireEvent.blur(box());
    await settle();
    expect(onSave).not.toHaveBeenCalled();
  });

  it("does not replace what is being typed, which is saved as a correction", async () => {
    const onSave = ok();
    const arrive = open(onSave);
    type("4");
    arrive(arrived("7", 7));
    expect(input().value).toBe("4");
    blur();
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0][0]).toMatchObject({ number_value: 4 });
  });

  it("does not replace typed text that happens to equal an earlier arrival", () => {
    const arrive = open(ok());
    type("7");
    arrive(arrived("7", 7));
    arrive(arrived("8", 8));
    expect(input().value).toBe("7");
  });

  it("saves nothing when the same number was typed as arrived", async () => {
    const onSave = ok();
    const arrive = open(onSave);
    type("7");
    arrive(arrived("7", 7));
    blur();
    await settle();
    expect(onSave).not.toHaveBeenCalled();
  });

  it("keeps a value whose save failed, and the next blur saves it", async () => {
    const onSave = ok().mockRejectedValueOnce(new Error("offline"));
    const arrive = open(onSave);
    type("4");
    blur();
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    arrive(arrived("7", 7));
    expect(input().value).toBe("4");
    blur();
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(2));
    expect(onSave.mock.calls[1][0]).toMatchObject({ number_value: 4 });
  });

  it("keeps text that cannot be read, with its message", () => {
    const arrive = open(ok());
    type("abc");
    blur();
    arrive(arrived("7", 7));
    expect(input().value).toBe("abc");
    expect(screen.getByRole("alert")).toBeTruthy();
  });

  it("keeps a second number typed while the first is being saved", async () => {
    const slow = defer();
    const onSave = vi.fn<(d: Data) => Promise<void>>().mockReturnValueOnce(slow.promise).mockResolvedValue(undefined);
    const arrive = open(onSave);
    type("4");
    blur();
    await settle(); // the save has started
    type("5");
    arrive(arrived("4", 4)); // the session read again after the first save
    await act(async () => slow.resolve());
    expect(input().value).toBe("5");
    blur();
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(2));
    expect(onSave.mock.calls[1][0]).toMatchObject({ number_value: 5 });
  });

  it("follows again once a correction is saved", async () => {
    const onSave = ok();
    const arrive = open(onSave, stored);
    type("2");
    blur();
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    arrive(arrived("2", 2));
    arrive(arrived("9", 9)); // another evaluator
    expect(input().value).toBe("9");
    blur();
    await settle();
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it("unticking brings back the number that arrived, not the blank from before it", async () => {
    const onSave = ok().mockRejectedValueOnce(new Error("offline"));
    const arrive = open(onSave);
    fireEvent.click(box());
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    arrive(arrived("7", 7));
    expect(box().getAttribute("aria-checked")).toBe("true");
    fireEvent.click(box());
    await settle();
    expect(input().value).toBe("7");
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it("unticking still brings back the number from before a tick that was saved", async () => {
    const onSave = ok();
    const arrive = open(onSave, stored);
    fireEvent.click(box());
    await settle(); // the save has started
    arrive(missedAnswer);
    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
    fireEvent.click(box());
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(2));
    expect(input().value).toBe("1½");
    expect(onSave.mock.calls[1][0]).toMatchObject({ number_value: 1.5, not_understood: false });
  });

  describe("undoing an edit", () => {
    it("typed and deleted around an arrival: the arrived number stays and shows", async () => {
      const onSave = ok();
      const arrive = open(onSave);
      type("4");
      arrive(arrived("7", 7));
      type("");
      blur();
      await settle();
      expect(onSave).not.toHaveBeenCalled();
      expect(input().value).toBe("7");
      // And it follows again.
      arrive(arrived("8", 8));
      expect(input().value).toBe("8");
    });

    it("typed and deleted before an arrival: the same", async () => {
      const onSave = ok();
      const arrive = open(onSave);
      type("4");
      type("");
      arrive(arrived("7", 7));
      blur();
      await settle();
      expect(onSave).not.toHaveBeenCalled();
      expect(input().value).toBe("7");
    });

    it("changed and put back over a stored number: the same", async () => {
      const onSave = ok();
      const arrive = open(onSave, arrived("2", 2));
      type("25");
      type("2");
      arrive(arrived("3", 3));
      blur();
      await settle();
      expect(onSave).not.toHaveBeenCalled();
      expect(input().value).toBe("3");
    });

    it("a number put back by its value, written another way, is also no change", async () => {
      const onSave = ok();
      const arrive = open(onSave, stored);
      type("15");
      type("1.5");
      arrive(arrived("3", 3));
      blur();
      await settle();
      expect(onSave).not.toHaveBeenCalled();
      expect(input().value).toBe("3");
    });

    it("after a failed save, deleting the number leaves the one that arrived", async () => {
      const onSave = ok().mockRejectedValueOnce(new Error("offline"));
      const arrive = open(onSave);
      type("4");
      blur();
      await waitFor(() => expect(toast.error).toHaveBeenCalled());
      arrive(arrived("7", 7));
      type("");
      blur();
      await settle();
      expect(onSave).toHaveBeenCalledTimes(1);
      expect(input().value).toBe("7");
    });

    it.each(["before", "after"])("a saved number deleted again, left %s the save is read back, is saved as blank", async (when) => {
      const onSave = ok();
      const arrive = open(onSave);
      type("4");
      blur();
      await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
      type("");
      if (when === "after") arrive(arrived("4", 4));
      expect(input().value).toBe("");
      blur();
      await waitFor(() => expect(onSave).toHaveBeenCalledTimes(2));
      expect(onSave.mock.calls[1][0]).toMatchObject({ answer_text: null, number_value: null, not_understood: false });
      await settle();
      if (when === "before") arrive(arrived("4", 4)); // a read from between the two saves
      expect(input().value).toBe("");
      arrive({ ...stored, answer_text: null, number_value: null });
      expect(input().value).toBe("");
      arrive(arrived("9", 9)); // another evaluator
      expect(input().value).toBe("9");
    });

    it("deleted while its save is still on its way: the blank is saved after it", async () => {
      const slow = defer();
      const onSave = vi.fn<(d: Data) => Promise<void>>().mockReturnValueOnce(slow.promise).mockResolvedValue(undefined);
      const arrive = open(onSave);
      type("4");
      blur();
      await settle();
      type("");
      blur();
      await settle();
      expect(onSave).toHaveBeenCalledTimes(1);
      arrive(arrived("4", 4));
      expect(input().value).toBe("");
      await act(async () => slow.resolve());
      await waitFor(() => expect(onSave).toHaveBeenCalledTimes(2));
      expect(onSave.mock.calls.map((c) => c[0].number_value)).toEqual([4, null]);
      expect(input().value).toBe("");
    });

    it("a read from before the save does not replace the number just saved", async () => {
      const slow = defer();
      const onSave = vi.fn<(d: Data) => Promise<void>>().mockReturnValueOnce(slow.promise);
      const arrive = open(onSave);
      type("4");
      blur();
      await settle();
      arrive(arrived("7", 7));
      await act(async () => slow.resolve());
      expect(input().value).toBe("4");
      arrive(arrived("4", 4));
      blur();
      await settle();
      expect(input().value).toBe("4");
      expect(onSave).toHaveBeenCalledTimes(1);
    });

    it("a tick that was not saved, taken back, leaves the 'Didn't catch it' that arrived", async () => {
      const onSave = ok().mockRejectedValueOnce(new Error("offline"));
      const arrive = open(onSave);
      fireEvent.click(box());
      await waitFor(() => expect(toast.error).toHaveBeenCalled());
      arrive(missedAnswer);
      fireEvent.click(box());
      await settle();
      expect(onSave).toHaveBeenCalledTimes(1);
      expect(box().getAttribute("aria-checked")).toBe("true");
    });

    it("an untick that was not saved, ticked again, leaves the number that arrived", async () => {
      const onSave = ok().mockRejectedValueOnce(new Error("offline"));
      const arrive = open(onSave, missedAnswer);
      fireEvent.click(box());
      await waitFor(() => expect(toast.error).toHaveBeenCalled());
      arrive(arrived("7", 7));
      fireEvent.click(box());
      await settle();
      expect(onSave).toHaveBeenCalledTimes(1);
      expect(input().value).toBe("7");
      expect(box().getAttribute("aria-checked")).toBe("false");
    });

    it("ticking back to the stored 'Didn't catch it' clears the message about unreadable text", async () => {
      const onSave = ok();
      open(onSave, missedAnswer);
      type("abc");
      blur();
      expect(screen.getByRole("alert")).toBeTruthy();
      fireEvent.click(box());
      await settle();
      expect(screen.queryByRole("alert")).toBeNull();
      expect(onSave).not.toHaveBeenCalled();
    });

    it("a tick saved over an arrived number still gives that number back", async () => {
      const onSave = ok().mockRejectedValueOnce(new Error("offline"));
      const arrive = open(onSave);
      fireEvent.click(box());
      await waitFor(() => expect(toast.error).toHaveBeenCalled());
      arrive(arrived("7", 7));
      arrive(arrived("8", 8));
      fireEvent.blur(box()); // tries again, and is saved
      await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
      fireEvent.click(box());
      await waitFor(() => expect(onSave).toHaveBeenCalledTimes(3));
      expect(onSave.mock.calls[2][0]).toMatchObject({ number_value: 8, not_understood: false });
    });
  });
});
