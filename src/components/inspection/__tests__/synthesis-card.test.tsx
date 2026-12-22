import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { InspectionProblem } from "@/types";
import { SynthesisCard } from "../synthesis-card";

const mocks = vi.hoisted(() => ({
  sessions: { data: undefined as unknown, isError: false, refetch: vi.fn() },
  synthesis: { loaded: true, assisted: false },
  read: {
    data: undefined as unknown,
    isError: false,
    fetchStatus: "idle" as "idle" | "fetching" | "paused",
    refetch: vi.fn(),
    written: [] as readonly string[],
  },
  link: vi.fn(),
  linkError: null as { message: string } | null,
  success: vi.fn(),
  error: vi.fn(),
}));

vi.mock("sonner", () => ({ toast: { success: mocks.success, error: mocks.error } }));
vi.mock("@/components/help/help-button", () => ({ HelpButton: () => null }));
vi.mock("@/hooks/use-sessions", () => ({
  useSessionsByTemplate: () => mocks.sessions,
  useStudyParticipants: (_: string, written: readonly string[]) => {
    mocks.read.written = written;
    return mocks.read;
  },
}));
vi.mock("@/hooks/use-synthesis", () => {
  const idle = () => ({ mutate: vi.fn(), isPending: false });
  return {
    useSynthesis: () => ({
      isError: false,
      refetch: vi.fn(),
      data: !mocks.synthesis.loaded ? undefined : {
        testProblems: [
          {
            id: "t1",
            template_id: "tpl",
            title: "Inês gave up on the filter",
            severity: 3,
            heuristic_id: null,
            issue_url: null,
            assisted: mocks.synthesis.assisted,
          },
        ],
        evidence: [
          { id: "e1", session_id: "s1", inspection_problem_id: null, test_problem_id: "t1" },
          { id: "e3", session_id: "s3", inspection_problem_id: null, test_problem_id: "t1" },
        ],
      },
    }),
    useSetProblemOutcome: idle,
    useToggleEvidence: idle,
    useAddTestProblem: idle,
    useDeleteTestProblem: idle,
    // One state per caller, as with the real mutation: a save stays pending.
    useLinkProblemIssue: () => {
      const [isPending, setPending] = useState(false);
      return {
        isPending,
        mutate: (input: unknown, options: { onSuccess: () => void; onError: (e: { message: string }) => void }) => {
          mocks.link(input);
          if (mocks.linkError) options.onError(mocks.linkError);
          else {
            setPending(true);
            options.onSuccess();
          }
        },
      };
    },
  };
});

const session = (id: string, over: object = {}) => ({
  id,
  status: "completed",
  is_pilot: false,
  participant_id: null as string | null,
  participants: null as { name: string } | null,
  ...over,
});
const SESSIONS = [
  session("s1", { participant_id: "ines", participants: { name: "Inês Duarte" } }),
  session("s2"),
  session("s3", { is_pilot: true }),
  session("s4", { status: "in_progress" }),
];

/** What the page reads: the sessions for the card, and every name with the study's own count. */
function study(sessions: unknown[], over: Partial<typeof mocks.read> & { total?: number | null } = {}) {
  const { total = sessions.length, ...read } = over;
  Object.assign(mocks.sessions, { data: sessions, isError: false });
  Object.assign(mocks.read, { data: { sessions, total }, isError: false, fetchStatus: "idle" }, read);
}
/** No answer yet, or none at all. */
function noRead(over: Partial<typeof mocks.read> = {}) {
  Object.assign(mocks.sessions, { data: undefined, isError: false });
  Object.assign(mocks.read, { data: undefined, isError: false, fetchStatus: "fetching" }, over);
}

const predicted = (over: Partial<InspectionProblem> = {}) =>
  ({
    id: "p1",
    inspection_id: "i1",
    title: "The price is hidden",
    agreed_severity: 2,
    heuristic_id: null,
    test_outcome: "untested",
    issue_url: null,
    ...over,
  }) as InspectionProblem;

type CardProps = Partial<Parameters<typeof SynthesisCard>[0]>;
const card = (props: CardProps = {}) => (
    <SynthesisCard
      inspectionId="i1"
      templateId="tpl"
      problems={[predicted()]}
      subjectKind="own"
      findings={[]}
      heuristics={[]}
      evaluatorCount={2}
      study={{ name: "Ticket app", repoUrl: "https://github.com/acme/ticket-app", tasks: [] }}
      {...props}
    />
);
const renderCard = (props?: CardProps) => render(card(props));

const isWaiting = (button: HTMLElement) => button.getAttribute("aria-disabled") === "true";
const issueButtons = () => screen.queryAllByRole("button", { name: "Open issue" });
const openTestProblem = async () => {
  fireEvent.click(issueButtons()[1]);
  return (await screen.findByRole("region", { name: "What will be sent" })).textContent ?? "";
};
const linkIssue = (number: number) => {
  fireEvent.change(screen.getByLabelText("Issue address"), {
    target: { value: `https://github.com/acme/ticket-app/issues/${number}` },
  });
  fireEvent.click(screen.getByRole("button", { name: "Link issue" }));
};

// jsdom has no ResizeObserver; tooltips and dialogs measure with one.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

beforeEach(() => {
  study(SESSIONS);
  mocks.linkError = null;
  Object.assign(mocks.synthesis, { loaded: true, assisted: false });
  vi.clearAllMocks();
});
// No vitest setup file in this project, so cleanup is explicit.
afterEach(cleanup);

describe("SynthesisCard issues", () => {
  it("both lists have the button on an inspection of the team's own design", () => {
    renderCard();
    expect(issueButtons()).toHaveLength(2);
  });

  it("a comparable product's predicted problems have no button", () => {
    renderCard({ subjectKind: "comparator" });
    expect(issueButtons()).toHaveLength(1);
    expect(issueButtons()[0].closest("li")?.textContent).toContain("gave up on the filter");
  });

  it("counts only completed sessions that are not pilots", async () => {
    renderCard();
    expect(await openTestProblem()).toContain("in 1 of 2 sessions");
  });

  it("hands the study's participant names to the guard", async () => {
    renderCard();
    const text = await openTestProblem();
    expect(text).toContain("[name removed] gave up on the filter");
    expect(text).not.toContain("Inês");
  });

  it("offers no issue while the participants are loading", async () => {
    noRead();
    renderCard({ problems: [predicted({ issue_url: "https://github.com/acme/ticket-app/issues/3" })] });
    const openers = [...issueButtons(), screen.getByRole("button", { name: "Change or remove the issue link" })];
    expect(openers).toHaveLength(2);
    for (const opener of openers) {
      expect(isWaiting(opener)).toBe(true);
      fireEvent.click(opener);
      expect(screen.queryByRole("dialog")).toBeNull();
    }
    // The issue already linked can still be followed.
    expect(screen.getByRole("link", { name: "Issue #3" })).toBeTruthy();
    expect(screen.queryByText(/Could not load/)).toBeNull();

    fireEvent.focus(openers[0]);
    expect((await screen.findByRole("tooltip")).textContent).toBe("Loading the study's participants...");
  });

  it("offers no issue when the participants could not be read, and says why", () => {
    noRead({ isError: true, fetchStatus: "idle" });
    renderCard();
    expect(issueButtons()).toHaveLength(2);
    for (const button of issueButtons()) {
      expect(isWaiting(button)).toBe(true);
      fireEvent.click(button);
      expect(screen.queryByRole("dialog")).toBeNull();
    }
    expect(screen.getByRole("alert").textContent).toBe(
      "Could not load the study's sessions and participants, so issues can't be opened yet. Choose Try again.",
    );
  });

  const FAILED = "Could not load the study's sessions and participants, so issues can't be opened yet. Choose Try again.";

  it("offers no issue when a later read fails, though older names are held, and can try again", () => {
    study(SESSIONS, { isError: true });
    renderCard();
    expect(issueButtons().map(isWaiting)).toEqual([true, true]);
    expect(screen.getByRole("alert").textContent).toContain(FAILED);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(mocks.read.refetch).toHaveBeenCalledTimes(1);
  });

  it.each(["fetching", "paused"] as const)(
    "offers no issue while a read is %s, though older names are held",
    async (fetchStatus) => {
      study(SESSIONS, { fetchStatus });
      renderCard({ problems: [predicted({ issue_url: "https://github.com/acme/ticket-app/issues/3" })] });
      const [button] = issueButtons();
      expect(isWaiting(button)).toBe(true);
      fireEvent.click(button);
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(screen.queryByRole("alert")).toBeNull();
      expect(screen.getByRole("link", { name: "Issue #3" })).toBeTruthy();
      fireEvent.focus(button);
      expect((await screen.findByRole("tooltip")).textContent).toBe("Loading the study's participants...");
    },
  );

  it.each([
    ["a pilot's", { is_pilot: true }],
    ["an unfinished session's", { status: "in_progress" }],
  ])("keeps %s participant's name out of the text", async (_, over) => {
    study([...SESSIONS, session("s5", { participant_id: "f", participants: { name: "Filter Costa" }, ...over })]);
    renderCard();
    const text = await openTestProblem();
    expect(text).not.toContain("filter");
    expect(text).toContain("on the [name removed]");
  });

  const HIDDEN =
    "Some sessions or participants of this study are not visible to you, so their names can't be checked. " +
    "Someone who can see them all, such as your instructor, can open the issue.";
  const expectNoIssue = (reason: string) => {
    for (const button of issueButtons()) {
      expect(isWaiting(button)).toBe(true);
      fireEvent.click(button);
      expect(screen.queryByRole("dialog")).toBeNull();
    }
    expect(screen.getByRole("alert").textContent).toBe(reason);
  };

  it.each([
    ["completed", {}],
    ["pilot", { is_pilot: true }],
    ["unfinished", { status: "in_progress" }],
  ])("offers no issue while a %s session's participant is hidden from the reader", (_, over) => {
    study([...SESSIONS, session("s5", { participant_id: "hidden", ...over })]);
    renderCard({ problems: [predicted({ issue_url: "https://github.com/acme/ticket-app/issues/3" })] });
    expect(issueButtons()).toHaveLength(1);
    expectNoIssue(HIDDEN);
    expect(screen.getByRole("link", { name: "Issue #3" })).toBeTruthy();
  });

  it("is not held back by an anonymized participant, or a session without one", () => {
    study([
      session("s1", { participant_id: "a", participants: { name: "Participant-3f9a2c" } }),
      session("s2"),
    ]);
    renderCard();
    expect(issueButtons().map(isWaiting)).toEqual([false, false]);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it.each([
    ["the study has a session the reader cannot see", 5],
    ["a session was read that the study no longer has", 3],
    ["the study's count is not given", null],
  ])("offers no issue when %s", (_, total) => {
    study(SESSIONS, { total });
    renderCard();
    expectNoIssue(HIDDEN);
  });

  it("says so when the study has too many sessions to read them all", () => {
    study(SESSIONS, { total: 1001 });
    renderCard();
    expectNoIssue(
      "This study has too many sessions to check every participant's name, so issues can't be opened here.",
    );
  });

  it.each(["sessions", "evidence"])("offers no issue until the %s its numbers come from are read", (missing) => {
    if (missing === "sessions") mocks.sessions.data = undefined;
    else mocks.synthesis.loaded = false;
    renderCard();
    expect(issueButtons().length).toBeGreaterThan(0);
    expect(issueButtons().every(isWaiting)).toBe(true);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("reads the sessions again too when it was they that failed", () => {
    Object.assign(mocks.sessions, { data: undefined, isError: true });
    renderCard();
    expect(screen.getByRole("alert").textContent).toBe(FAILED);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(mocks.sessions.refetch).toHaveBeenCalledTimes(1);
  });

  it("keeps the keyboard on Try again while it reads, and near by once it is done", async () => {
    let finish = () => {};
    mocks.read.refetch.mockImplementationOnce(() => new Promise<void>((resolve) => (finish = resolve)));
    study(SESSIONS, { isError: true });
    const view = renderCard();
    const again = screen.getByRole("button", { name: "Try again" });
    again.focus();
    fireEvent.click(again);
    expect(document.activeElement).toBe(again);
    expect(isWaiting(again)).toBe(true);
    fireEvent.click(again);
    expect(mocks.read.refetch).toHaveBeenCalledTimes(1);

    study(SESSIONS);
    await act(async () => finish());
    view.rerender(card());
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    expect(document.activeElement?.textContent).toContain("After testing");
    expect(document.activeElement).not.toBe(document.body);
  });

  it("keeps the keyboard in the dialog after trying again from there", async () => {
    const view = renderCard();
    // Opening reads again, and this time it fails.
    study(SESSIONS, { isError: true });
    fireEvent.click(issueButtons()[1]);
    const dialog = screen.getByRole("dialog");
    const again = await within(dialog).findByRole("button", { name: "Try again" });
    again.focus();
    let finish = () => {};
    mocks.read.refetch.mockImplementationOnce(() => new Promise<void>((resolve) => (finish = resolve)));
    fireEvent.click(again);
    expect(document.activeElement).toBe(again);

    study(SESSIONS);
    await act(async () => finish());
    view.rerender(card());
    expect(within(dialog).queryByRole("button", { name: "Try again" })).toBeNull();
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
  });

  it("reads the names again on opening, and shows no text until they are in", async () => {
    let finish = () => {};
    mocks.read.refetch.mockImplementationOnce(() => new Promise<void>((resolve) => (finish = resolve)));
    renderCard();
    fireEvent.click(issueButtons()[1]);
    const dialog = screen.getByRole("dialog");
    expect(mocks.read.refetch).toHaveBeenCalledTimes(1);
    expect(dialog.textContent).toContain("Loading the study's participants...");
    expect(dialog.textContent).not.toContain("gave up");
    // Not in the address field, which would open a phone's keyboard.
    expect(document.activeElement).toBe(dialog);

    study([...SESSIONS, session("s5", { participant_id: "f", participants: { name: "Filter Costa" } })]);
    await act(async () => finish());
    expect(screen.getByRole("region", { name: "What will be sent" }).textContent).toContain("on the [name removed]");
    expect(dialog.contains(document.activeElement)).toBe(true);
  });

  it("warns of a wording a model suggested, only where the model read what participants said", async () => {
    mocks.synthesis.assisted = true;
    renderCard({ problems: [predicted({ assisted: true })] });
    await openTestProblem();
    const warning = /suggested by a model that may have read participants' answers/;
    expect(screen.getByRole("dialog").textContent).toMatch(warning);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.click(issueButtons()[0]);
    await screen.findByRole("region", { name: "What will be sent" });
    expect(screen.getByRole("dialog").textContent).not.toMatch(warning);
  });

  it("asks for names read after everything written that an issue can carry", () => {
    renderCard({
      findings: [{ id: "f1", problem_id: "p1", location: "Fare screen" }] as never,
      heuristics: [{ id: "h1", code: "H1", name: "Visibility" }],
      study: { name: "Ticket app", repoUrl: null, tasks: [{ name: "Buy a ticket", from_problem_id: "p1" }] },
    });
    for (const text of [
      "The price is hidden",
      "Inês gave up on the filter",
      "Fare screen",
      "Visibility",
      "H1",
      "Buy a ticket",
      "Ticket app",
    ]) {
      expect(mocks.read.written).toContain(text);
    }
  });

  it("keeps the address on the right problem, of either kind", () => {
    renderCard();
    fireEvent.click(issueButtons()[0]);
    linkIssue(12);
    expect(mocks.link).toHaveBeenLastCalledWith({
      kind: "predicted",
      problemId: "p1",
      inspectionId: "i1",
      issueUrl: "https://github.com/acme/ticket-app/issues/12",
    });
    expect(mocks.success).toHaveBeenLastCalledWith("Issue linked");

    cleanup();
    renderCard();
    fireEvent.click(issueButtons()[1]);
    linkIssue(13);
    expect(mocks.link).toHaveBeenLastCalledWith({
      kind: "test_only",
      problemId: "t1",
      templateId: "tpl",
      issueUrl: "https://github.com/acme/ticket-app/issues/13",
    });
  });

  it("removes a link by saving null", () => {
    renderCard({ problems: [predicted({ issue_url: "https://github.com/acme/ticket-app/issues/3" })] });
    fireEvent.click(screen.getByRole("button", { name: "Change or remove the issue link" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove link" }));
    expect(mocks.link).toHaveBeenLastCalledWith(expect.objectContaining({ issueUrl: null }));
    expect(mocks.success).toHaveBeenLastCalledWith("Issue link removed");
  });

  it("says why a save failed and leaves the dialog open", () => {
    // A database error reaches the caller as a plain object, not an Error.
    mocks.linkError = { message: "You may no longer have access to this problem." };
    renderCard();
    fireEvent.click(issueButtons()[0]);
    linkIssue(12);
    expect(mocks.error).toHaveBeenCalledWith("You may no longer have access to this problem.");
    expect(mocks.success).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("does not show one row's save as another's", async () => {
    renderCard();
    fireEvent.click(issueButtons()[0]);
    linkIssue(12);
    const first = within(screen.getByRole("dialog"));
    expect(first.getByRole("button", { name: "Link issue" }).getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(first.getByRole("button", { name: "Close" }));

    await waitFor(() => expect(isWaiting(issueButtons()[1])).toBe(false));
    fireEvent.click(issueButtons()[1]);
    expect(screen.getByRole("button", { name: "Link issue" }).getAttribute("aria-disabled")).toBeNull();
    expect((screen.getByLabelText("Issue address") as HTMLInputElement).value).toBe("");
  });
});
