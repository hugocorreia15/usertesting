import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { InspectionProblem } from "@/types";
import { SynthesisCard } from "../synthesis-card";

const mocks = vi.hoisted(() => ({
  sessions: { data: undefined as unknown, isError: false },
  link: vi.fn(),
  linkError: null as { message: string } | null,
  success: vi.fn(),
  error: vi.fn(),
}));

vi.mock("sonner", () => ({ toast: { success: mocks.success, error: mocks.error } }));
vi.mock("@/components/help/help-button", () => ({ HelpButton: () => null }));
vi.mock("@/hooks/use-sessions", () => ({ useSessionsByTemplate: () => mocks.sessions }));
vi.mock("@/hooks/use-synthesis", () => {
  const idle = () => ({ mutate: vi.fn(), isPending: false });
  return {
    useSynthesis: () => ({
      data: {
        testProblems: [
          {
            id: "t1",
            template_id: "tpl",
            title: "Inês gave up on the filter",
            severity: 3,
            heuristic_id: null,
            issue_url: null,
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
  participants: null,
  ...over,
});
const SESSIONS = [
  session("s1", { participants: { name: "Inês Duarte" } }),
  session("s2"),
  session("s3", { is_pilot: true }),
  session("s4", { status: "in_progress" }),
];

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

function renderCard(props: Partial<Parameters<typeof SynthesisCard>[0]> = {}) {
  render(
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
    />,
  );
}

const issueButtons = () => screen.queryAllByRole("button", { name: "Open issue" });
const openTestProblem = () => {
  fireEvent.click(issueButtons()[1]);
  return screen.getByRole("region", { name: "What will be sent" }).textContent ?? "";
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
  mocks.sessions = { data: SESSIONS, isError: false };
  mocks.linkError = null;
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

  it("counts only completed sessions that are not pilots", () => {
    renderCard();
    expect(openTestProblem()).toContain("in 1 of 2 sessions");
  });

  it("hands the study's participant names to the guard", () => {
    renderCard();
    const text = openTestProblem();
    expect(text).toContain("[name removed] gave up on the filter");
    expect(text).not.toContain("Inês");
  });

  const isWaiting = (button: HTMLElement) => button.getAttribute("aria-disabled") === "true";

  it("offers no issue while the participants are loading", async () => {
    mocks.sessions = { data: undefined, isError: false };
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
    expect(screen.queryByText(/Could not load the study's participants/)).toBeNull();

    fireEvent.focus(openers[0]);
    expect((await screen.findByRole("tooltip")).textContent).toBe("Loading the study's participants...");
  });

  it("offers no issue when the participants could not be read, and says why", () => {
    mocks.sessions = { data: undefined, isError: true };
    renderCard();
    expect(issueButtons()).toHaveLength(2);
    for (const button of issueButtons()) {
      expect(isWaiting(button)).toBe(true);
      fireEvent.click(button);
      expect(screen.queryByRole("dialog")).toBeNull();
    }
    expect(screen.getByRole("alert").textContent).toBe(
      "Could not load the study's participants, so issues can't be opened yet. Reload the page.",
    );
  });

  it("keeps the dialog when a later read fails and the names are already held", () => {
    mocks.sessions = { data: SESSIONS, isError: true };
    renderCard();
    expect(openTestProblem()).toContain("[name removed]");
  });

  const HIDDEN =
    "Some participants of this study are not visible to you, so their names can't be checked. " +
    "Ask a teammate who ran the sessions, or your instructor, to open the issue.";
  const CUT = "This study has too many sessions to check every participant's name, so issues can't be opened here.";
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
    mocks.sessions = {
      data: [...SESSIONS, session("s5", { participant_id: "hidden", ...over })],
      isError: false,
    };
    renderCard({ problems: [predicted({ issue_url: "https://github.com/acme/ticket-app/issues/3" })] });
    expect(issueButtons()).toHaveLength(1);
    expectNoIssue(HIDDEN);
    expect(screen.getByRole("link", { name: "Issue #3" })).toBeTruthy();
  });

  it("is not held back by an anonymized participant, or a session without one", () => {
    mocks.sessions = {
      data: [
        session("s1", { participant_id: "a", participants: { name: "Participant-3f9a2c" } }),
        session("s2", { participant_id: null }),
      ],
      isError: false,
    };
    renderCard();
    expect(issueButtons().map(isWaiting)).toEqual([false, false]);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  const many = (count: number) => Array.from({ length: count }, (_, i) => session(`n${i}`));

  it("takes the names as incomplete at the server's row limit", () => {
    mocks.sessions = { data: many(1000), isError: false };
    renderCard({ problems: [] });
    expectNoIssue(CUT);
  });

  it("offers the issue one session short of the row limit", () => {
    mocks.sessions = { data: many(999), isError: false };
    renderCard({ problems: [] });
    expect(issueButtons().map(isWaiting)).toEqual([false]);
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

  it("does not show one row's save as another's", () => {
    renderCard();
    fireEvent.click(issueButtons()[0]);
    linkIssue(12);
    const first = within(screen.getByRole("dialog"));
    expect(first.getByRole("button", { name: "Link issue" }).getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(first.getByRole("button", { name: "Close" }));

    fireEvent.click(issueButtons()[1]);
    expect(screen.getByRole("button", { name: "Link issue" }).getAttribute("aria-disabled")).toBeNull();
    expect((screen.getByLabelText("Issue address") as HTMLInputElement).value).toBe("");
  });
});
