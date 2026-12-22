import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { toast } from "sonner";
import { ConsentTextChangedError } from "@/lib/consent-record";
import type { TestSessionWithRelations } from "@/types";

/**
 * The session page's consent record: what was kept, how to read it, and how an
 * evaluator records consent given in person. The text recorded is always the
 * text on screen, taken when the dialog opened.
 */
type Callbacks = { onSuccess?: () => void; onError?: (e: Error) => void };

const hook = vi.hoisted(() => ({
  mutate: (() => {}) as (...args: unknown[]) => void,
  isPending: false,
}));

vi.mock("@/hooks/use-sessions", () => ({
  useRecordConsent: () => ({ mutate: hook.mutate, isPending: hook.isPending }),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { ConsentRecord } from "../consent-record";

const writeText = vi.fn<(text: string) => Promise<void>>();

beforeAll(() => {
  // jsdom has no ResizeObserver; the tooltip's positioning uses one.
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  hook.mutate = () => {};
  hook.isPending = false;
});

const STUDY_TEXT =
  "  This study tests a transit ticket app.\nYou can stop at any time.\n";
const KEPT_TEXT = "This study tests a transit ticket app.\nYou can stop at any time.";
const AT = "2026-05-03T10:15:30.123456+00:00";

function session(
  over: Partial<TestSessionWithRelations> = {},
  studyText: string | null = STUDY_TEXT,
): TestSessionWithRelations {
  return {
    id: "s1",
    template_id: "t1",
    participant_id: "p1",
    status: "completed",
    consent_accepted_at: null,
    consent_method: null,
    consent_text: null,
    consent_text_kept: false,
    templates: { id: "t1", name: "Transit tickets", consent_text: studyText },
    ...over,
  } as unknown as TestSessionWithRelations;
}

const keptJoin = (studyText: string | null = KEPT_TEXT) =>
  session(
    {
      consent_accepted_at: AT,
      consent_method: "join_form",
      consent_text: KEPT_TEXT,
      consent_text_kept: true,
    },
    studyText,
  );

const dialog = () => screen.getByRole("dialog");

describe("ConsentRecord, a session with consent on file", () => {
  it("reads a join-form consent and shows the text it kept", () => {
    render(<ConsentRecord session={keptJoin()} />);
    const badge = screen.getByRole("button", { name: /Consent accepted/ });
    expect(badge.textContent).toContain(`Consent accepted ${new Date(AT).toLocaleDateString()}`);
    expect(badge.textContent).not.toContain("text not kept");

    fireEvent.click(badge);
    const d = dialog();
    expect(within(d).getByText("Consent for this session")).toBeTruthy();
    expect(
      within(d).getByText(
        `Accepted by the participant on the join form on ${new Date(AT).toLocaleString()}.`,
      ),
    ).toBeTruthy();
    expect(within(d).getByText("Text the participant accepted")).toBeTruthy();
    expect(within(d).getByText(/This study tests a transit ticket app\./)).toBeTruthy();
    expect(within(d).getByRole("button", { name: "Copy text" })).toBeTruthy();
    expect(within(d).queryByText(/has been edited since/)).toBeNull();
  });

  it("copies the kept text exactly", async () => {
    writeText.mockResolvedValue(undefined);
    render(<ConsentRecord session={keptJoin()} />);
    fireEvent.click(screen.getByRole("button", { name: /Consent accepted/ }));
    fireEvent.click(within(dialog()).getByRole("button", { name: "Copy text" }));
    expect(writeText).toHaveBeenCalledWith(KEPT_TEXT);
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Copied"));
  });

  it("says so when the study's text has been edited since, and shows the kept one", () => {
    render(<ConsentRecord session={keptJoin("This study tests a new transit ticket app.")} />);
    fireEvent.click(screen.getByRole("button", { name: /Consent accepted/ }));
    const d = dialog();
    expect(
      within(d).getByText(
        "The study's consent text has been edited since. This is the version that applied to this session.",
      ),
    ).toBeTruthy();
    expect(within(d).getByText(/This study tests a transit ticket app\./)).toBeTruthy();
    expect(within(d).queryByText(/a new transit ticket app/)).toBeNull();
  });

  it("reads a consent the evaluator recorded", () => {
    render(
      <ConsentRecord
        session={session({
          consent_accepted_at: AT,
          consent_method: "recorded_by_evaluator",
          consent_text: KEPT_TEXT,
          consent_text_kept: true,
        })}
      />,
    );
    const badge = screen.getByRole("button", { name: /Consent recorded/ });
    fireEvent.click(badge);
    const d = dialog();
    expect(
      within(d).getByText(
        `Recorded by the evaluator on ${new Date(AT).toLocaleString()}, for consent given on paper or out loud.`,
      ),
    ).toBeTruthy();
    expect(within(d).getByText("The study's consent text when consent was recorded")).toBeTruthy();
  });

  it("says there is no text when the study had none, with nothing to copy", () => {
    render(
      <ConsentRecord
        session={session(
          {
            consent_accepted_at: AT,
            consent_method: "recorded_by_evaluator",
            consent_text: null,
            consent_text_kept: true,
          },
          null,
        )}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Consent recorded/ }));
    const d = dialog();
    expect(
      within(d).getByText(
        "This study had no consent text in Avalux when consent was recorded, so there is no text to show.",
      ),
    ).toBeTruthy();
    expect(within(d).queryByRole("button", { name: "Copy text" })).toBeNull();
  });

  it("says plainly that an older session's text was not kept, and never shows today's text", () => {
    render(
      <ConsentRecord
        session={session({
          consent_accepted_at: AT,
          consent_method: "join_form",
          consent_text: null,
          consent_text_kept: false,
        })}
      />,
    );
    const badge = screen.getByRole("button", { name: /Consent accepted/ });
    expect(badge.textContent).toContain("(text not kept)");
    fireEvent.click(badge);
    const d = dialog();
    expect(
      within(d).getByText(
        "Avalux did not keep consent texts when this consent was recorded, so the exact wording is not on file. The study's current text may be different.",
      ),
    ).toBeTruthy();
    expect(within(d).queryByText(/transit ticket app/)).toBeNull();
    expect(within(d).queryByRole("button", { name: "Copy text" })).toBeNull();
  });

  it("scrolls a long kept text inside the dialog, reachable by keyboard", () => {
    const long = Array.from(
      { length: 20 },
      (_, i) => `Paragraph ${i + 1}. The ticket app records which screens you open.`,
    ).join("\n\n");
    render(
      <ConsentRecord
        session={session(
          {
            consent_accepted_at: AT,
            consent_method: "join_form",
            consent_text: long,
            consent_text_kept: true,
          },
          long,
        )}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Consent accepted/ }));
    const box = within(dialog()).getByText(/Paragraph 20\./);
    expect(box.className).toContain("overflow-y-auto");
    expect(box.tabIndex).toBe(0);
    expect(box.textContent).toBe(long);
  });
});

describe("ConsentRecord, recording consent given in person", () => {
  it("shows the study's current text and records exactly that text", () => {
    const mutate = vi.fn();
    hook.mutate = mutate;
    render(<ConsentRecord session={session()} />);
    fireEvent.click(screen.getByRole("button", { name: "Record consent obtained" }));
    const d = dialog();
    expect(within(d).getByText("Record consent for this session?")).toBeTruthy();
    expect(
      within(d).getByText(
        "Use this when the participant agreed on paper or out loud. Avalux keeps the study's consent text with this session, as it reads now:",
      ),
    ).toBeTruthy();
    const box = within(d).getByText(/This study tests a transit ticket app\./);
    expect(box.textContent).toBe(STUDY_TEXT);
    expect(within(d).getByText("Once recorded, consent can't be changed or removed.")).toBeTruthy();
    expect(within(d).getByRole("button", { name: "Cancel" })).toBeTruthy();

    fireEvent.click(within(d).getByRole("button", { name: "Record consent" }));
    expect(mutate).toHaveBeenCalledTimes(1);
    expect(mutate).toHaveBeenCalledWith(
      { sessionId: "s1", shownText: STUDY_TEXT },
      expect.anything(),
    );
  });

  it("records the text shown when the dialog opened, even if the study's text is read again meanwhile", () => {
    const mutate = vi.fn();
    hook.mutate = mutate;
    const { rerender } = render(<ConsentRecord session={session()} />);
    fireEvent.click(screen.getByRole("button", { name: "Record consent obtained" }));
    rerender(<ConsentRecord session={session({}, "Edited: the ticket app now records your location.")} />);
    const d = dialog();
    expect(within(d).getByText(/This study tests a transit ticket app\./)).toBeTruthy();
    expect(within(d).queryByText(/Edited: the ticket app/)).toBeNull();
    fireEvent.click(within(d).getByRole("button", { name: "Record consent" }));
    expect(mutate).toHaveBeenCalledWith(
      { sessionId: "s1", shownText: STUDY_TEXT },
      expect.anything(),
    );
  });

  it("says only the date and time are kept when the study has no text, and records an empty text", () => {
    const mutate = vi.fn();
    hook.mutate = mutate;
    render(<ConsentRecord session={session({}, null)} />);
    fireEvent.click(screen.getByRole("button", { name: "Record consent obtained" }));
    const d = dialog();
    expect(
      within(d).getByText(
        "This study has no consent text in Avalux, so only the date and time are kept. To keep the wording too, add it on the study's Basics tab first.",
      ),
    ).toBeTruthy();
    expect(within(d).queryByText(/as it reads now/)).toBeNull();
    fireEvent.click(within(d).getByRole("button", { name: "Record consent" }));
    expect(mutate).toHaveBeenCalledWith({ sessionId: "s1", shownText: "" }, expect.anything());
  });

  it("treats a study text of only spaces as no text", () => {
    const mutate = vi.fn();
    hook.mutate = mutate;
    render(<ConsentRecord session={session({}, "  \n ")} />);
    fireEvent.click(screen.getByRole("button", { name: "Record consent obtained" }));
    expect(within(dialog()).getByText(/only the date and time are kept/)).toBeTruthy();
    fireEvent.click(within(dialog()).getByRole("button", { name: "Record consent" }));
    expect(mutate).toHaveBeenCalledWith(
      { sessionId: "s1", shownText: "  \n " },
      expect.anything(),
    );
  });

  it("scrolls a long study text inside the dialog, reachable by keyboard", () => {
    const long = Array.from(
      { length: 20 },
      (_, i) => `Paragraph ${i + 1}. The ticket app records which screens you open.`,
    ).join("\n\n");
    render(<ConsentRecord session={session({}, long)} />);
    fireEvent.click(screen.getByRole("button", { name: "Record consent obtained" }));
    const box = within(dialog()).getByText(/Paragraph 20\./);
    expect(box.className).toContain("overflow-y-auto");
    expect(box.tabIndex).toBe(0);
  });

  it("says when consent is recorded and closes", async () => {
    hook.mutate = (_input: unknown, opts: unknown) => (opts as Callbacks).onSuccess?.();
    render(<ConsentRecord session={session()} />);
    fireEvent.click(screen.getByRole("button", { name: "Record consent obtained" }));
    fireEvent.click(within(dialog()).getByRole("button", { name: "Record consent" }));
    expect(toast.success).toHaveBeenCalledWith("Consent recorded");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("closes when the study's text changed, so the next try shows the new text", async () => {
    hook.mutate = (_input: unknown, opts: unknown) =>
      (opts as Callbacks).onError?.(new ConsentTextChangedError());
    const { rerender } = render(<ConsentRecord session={session()} />);
    fireEvent.click(screen.getByRole("button", { name: "Record consent obtained" }));
    fireEvent.click(within(dialog()).getByRole("button", { name: "Record consent" }));
    expect(toast.error).toHaveBeenCalledWith(
      "The study's consent text changed while this was open. Check it and record again.",
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    // The session read again carries the new text, and the next dialog shows it.
    const mutate = vi.fn();
    hook.mutate = mutate;
    rerender(<ConsentRecord session={session({}, "Edited: the ticket app now records your location.")} />);
    fireEvent.click(screen.getByRole("button", { name: "Record consent obtained" }));
    expect(within(dialog()).getByText(/Edited: the ticket app/)).toBeTruthy();
    fireEvent.click(within(dialog()).getByRole("button", { name: "Record consent" }));
    expect(mutate).toHaveBeenCalledWith(
      { sessionId: "s1", shownText: "Edited: the ticket app now records your location." },
      expect.anything(),
    );
  });

  it("stays open on any other failure, so it can be tried again", () => {
    hook.mutate = (_input: unknown, opts: unknown) =>
      (opts as Callbacks).onError?.(new Error("network"));
    render(<ConsentRecord session={session()} />);
    fireEvent.click(screen.getByRole("button", { name: "Record consent obtained" }));
    fireEvent.click(within(dialog()).getByRole("button", { name: "Record consent" }));
    expect(toast.error).toHaveBeenCalledWith("Couldn't record consent. Try again.");
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("cannot be pressed twice while recording", () => {
    hook.isPending = true;
    render(<ConsentRecord session={session()} />);
    fireEvent.click(screen.getByRole("button", { name: "Record consent obtained" }));
    expect(
      (within(dialog()).getByRole("button", { name: "Record consent" }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it("never records on another session after moving to it with the dialog open", async () => {
    const mutate = vi.fn();
    hook.mutate = mutate;
    // As the session page renders it: the route keeps its component mounted
    // when only the session in the address changes.
    const Page = ({ s }: { s: TestSessionWithRelations }) => (
      <ConsentRecord key={s.id} session={s} />
    );
    const { rerender } = render(<Page s={session()} />);
    fireEvent.click(screen.getByRole("button", { name: "Record consent obtained" }));
    rerender(<Page s={session({ id: "s2" }, "A different study's text.")} />);
    const stale = screen.queryByRole("button", { name: "Record consent" });
    if (stale) fireEvent.click(stale);
    expect(mutate).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("records nothing when cancelled", async () => {
    const mutate = vi.fn();
    hook.mutate = mutate;
    render(<ConsentRecord session={session()} />);
    fireEvent.click(screen.getByRole("button", { name: "Record consent obtained" }));
    fireEvent.click(within(dialog()).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(mutate).not.toHaveBeenCalled();
  });
});
