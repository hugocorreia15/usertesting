import { describe, it, expect, vi, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { SeqRating } from "../seq-rating";
import { NoTimeDialog } from "../no-time-dialog";

afterEach(cleanup);

describe("the ease question", () => {
  it("can be left with Escape, with the X and with its button, and rates nothing", () => {
    const onBack = vi.fn();
    const onSelect = vi.fn();
    render(<SeqRating open onSelect={onSelect} onBack={onBack} />);
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.click(screen.getByRole("button", { name: "Back to the task" }));
    expect(onBack).toHaveBeenCalledTimes(3);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("a rating is not taken for a step back", () => {
    const onBack = vi.fn();
    const onSelect = vi.fn();
    render(<SeqRating open onSelect={onSelect} onBack={onBack} />);
    fireEvent.click(screen.getByRole("button", { name: "6 of 7" }));
    expect(onSelect).toHaveBeenCalledWith(6);
    expect(onBack).not.toHaveBeenCalled();
  });
});

describe("the clock that was not started", () => {
  it("offers the way back first and closing without a time second", () => {
    const onBack = vi.fn();
    const onWithoutTime = vi.fn();
    render(<NoTimeDialog open onBack={onBack} onWithoutTime={onWithoutTime} />);
    fireEvent.click(screen.getByRole("button", { name: "Close without a time" }));
    expect(onWithoutTime).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Back to the task" }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });
});
