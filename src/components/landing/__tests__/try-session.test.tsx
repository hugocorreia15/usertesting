import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clock, TrySession } from "../try-session";

const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

describe("the session to try on the front page", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "performance"] });
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("stands still until something is pressed", () => {
    render(<TrySession />);
    act(() => void vi.advanceTimersByTime(5000));
    expect(screen.getByText("00:23.9")).toBeTruthy();
  });

  it("logs at the second of the press, and starts the clock", () => {
    render(<TrySession />);
    press("Hesitation");
    expect(screen.getByText("Hesitation at 00:23.9")).toBeTruthy();
    act(() => void vi.advanceTimersByTime(2000));
    press("Misread a label");
    expect(screen.getByText("Misread a label at 00:25.9")).toBeTruthy();
    expect(screen.getByText("2 errors, 2 hesitations logged")).toBeTruthy();
  });

  it("takes the last one back, down to none", () => {
    render(<TrySession />);
    press("Undo");
    expect(screen.getByText("Hesitation at 00:08.2")).toBeTruthy();
    press("Undo");
    expect(screen.getByText("Nothing logged yet")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Undo" })).toHaveProperty("disabled", true);
  });

  it("stops at the end of the tape and can start again", () => {
    render(<TrySession />);
    press("Wrong button");
    act(() => void vi.advanceTimersByTime(60_000));
    expect(screen.getByText("01:00.0")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Wrong button" })).toBeNull();
    press("Watch from the start");
    expect(screen.getByText("00:00.0")).toBeTruthy();
    expect(screen.getByText("Nothing logged yet")).toBeTruthy();
  });

  it("writes minutes, seconds and tenths", () => {
    expect(clock(0)).toBe("00:00.0");
    expect(clock(8.2)).toBe("00:08.2");
    expect(clock(60)).toBe("01:00.0");
  });
});
