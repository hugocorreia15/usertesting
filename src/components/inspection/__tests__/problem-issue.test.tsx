import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ProblemIssue, type ProblemIssueProps } from "@/components/inspection/problem-issue";
import { buildIssueDraft, githubIssue, issueText, type IssueFacts } from "@/lib/issue-draft";
import type { GitHubTarget } from "@/lib/issue-repo";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

const REPO = "https://github.com/acme/ticket-app";
const ISSUE = `${REPO}/issues/12`;
const target: GitHubTarget = { kind: "github", owner: "acme", repo: "ticket-app", webUrl: REPO };

const facts = (over: Partial<IssueFacts> = {}): IssueFacts => ({
  kind: "predicted",
  title: "Saving a schedule gives no confirmation",
  severity: { value: 3, agreed: true },
  heuristics: [{ code: "H1", name: "Visibility of system status" }],
  heuristicsFromFindings: false,
  locations: ["Schedule editor"],
  foundBy: { evaluators: 3, of: 4 },
  outcome: "confirmed",
  sessionsShowing: 2,
  sessionsCounted: 5,
  taskName: "Set a weekly schedule",
  studyName: "SmartHome thermostat app",
  detailsUrl: "https://avalux.example/inspections/i1",
  ...over,
});

const onSaveLink = vi.fn();
const element = (over: Partial<ProblemIssueProps> = {}) => (
  <ProblemIssue
    facts={facts()}
    repoUrl={REPO}
    people={[]}
    linkedUrl={null}
    saving={false}
    onSaveLink={onSaveLink}
    {...over}
  />
);

const MANAGE = "Change or remove the issue link";
const button = (name: string) => screen.getByRole("button", { name });
const field = () => screen.getByLabelText<HTMLInputElement>("Issue address");
const preview = () => screen.getByRole("region", { name: "What will be sent" });
const dialogText = () => screen.getByRole("dialog").textContent;

function open(over: Partial<ProblemIssueProps> = {}) {
  const view = render(element(over));
  fireEvent.click(button(over.linkedUrl ? MANAGE : "Open issue"));
  return view;
}

function link(address: string) {
  fireEvent.change(field(), { target: { value: address } });
  fireEvent.click(button("Link issue"));
}

/** Keeps the link as the page would, so what follows a save can be seen. */
function Kept({ start }: { start: string | null }) {
  const [url, setUrl] = useState(start);
  return element({ linkedUrl: url, onSaveLink: setUrl });
}

const writeText = vi.fn();
beforeEach(() => {
  // jsdom has none, and a tooltip that opens on focus measures itself.
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  writeText.mockResolvedValue(undefined);
  vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { clipboard: { writeText } }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

describe("what is sent", () => {
  it("opens GitHub's form for the study's repository, filled in", () => {
    open();
    const go = screen.getByRole("link", { name: "Open on GitHub" });
    expect(go.getAttribute("href")).toBe(githubIssue(target, facts(), []).url);
    expect(go.getAttribute("href")).toMatch(/^https:\/\/github\.com\/acme\/ticket-app\/issues\/new\?title=/);
    expect(go.getAttribute("target")).toBe("_blank");
    expect(go.getAttribute("rel")).toContain("noopener");
    expect(go.getAttribute("rel")).toContain("noreferrer");
    expect(dialogText()).toContain(
      "Goes to acme/ticket-app on GitHub. If the repository is public, anyone can read the issue.",
    );
  });

  const LINE =
    "The names Avalux recognises are replaced, but not everything can be caught, so read it before you";

  it("shows exactly what will be sent, and promises no more than the guard does", () => {
    open();
    expect(preview().textContent).toBe(issueText(githubIssue(target, facts(), []).draft));
    expect(preview().textContent).toContain("Saving a schedule gives no confirmation");
    expect(preview().textContent).toContain("Seen in testing");
    expect(dialogText()).toContain(
      `Only the text above goes to GitHub. ${LINE} open it.`,
    );
    expect(dialogText()).not.toMatch(/never|before you submit/);
    expect(dialogText()).not.toContain("looked personal");
  });

  it("says when something that looked personal was replaced", () => {
    open({ facts: facts({ title: "Inês gave up on the filter" }), people: ["Inês Duarte"] });
    expect(preview().textContent).toContain("[name removed] gave up on the filter");
    expect(dialogText()).toContain(
      "1 detail that looked personal was replaced, such as a name or an email address.",
    );
  });

  it("says when a model may have worded the problem", () => {
    const warning =
      "This wording was suggested by a model that may have read participants' answers. Check that it quotes nobody.";
    const view = open({ assisted: true });
    expect(dialogText()).toContain(warning);
    view.rerender(element());
    expect(dialogText()).not.toContain(warning);
  });

  it.each([null, "https://gitlab.com/acme/ticket-app"])("speaks of copying when the repository is %s", (repoUrl) => {
    open({ repoUrl });
    expect(dialogText()).toContain(`Only the text above is copied. ${LINE} share it.`);
    expect(dialogText()).not.toContain("goes to GitHub");
  });

  it("counts several replaced details in the plural", () => {
    open({
      facts: facts({ title: "Inês gave up", locations: ["Inês's page", "Seen by Inês"] }),
      people: ["Inês Duarte"],
    });
    expect(dialogText()).toContain("3 details that looked personal were replaced, such as");
  });

  it("shows, copies and sends the same text when lines are dropped to fit in the link", () => {
    const long = "🎫".repeat(300);
    open({
      facts: facts({
        title: long,
        locations: [`${long}a`, `${long}b`, `${long}c`],
        taskName: long,
        studyName: long,
        heuristics: ["x", "y", "z"].map((end) => ({ code: null, name: long + end })),
      }),
    });
    expect(preview().textContent).toContain("Shortened to fit in a link");
    const sent = new URL(screen.getByRole("link", { name: "Open on GitHub" }).getAttribute("href")!).searchParams;
    expect(preview().textContent).toBe(`${sent.get("title")}\n\n${sent.get("body")}`);
    fireEvent.click(button("Copy text"));
    expect(writeText).toHaveBeenCalledWith(preview().textContent);
  });

  it("the preview can be reached and scrolled from the keyboard", () => {
    open();
    expect(preview().tabIndex).toBe(0);
  });
});

describe("a repository that cannot be filled in", () => {
  it("offers only copying when the repository is not on GitHub", () => {
    open({ repoUrl: "https://gitlab.com/acme/ticket-app" });
    expect(screen.queryByRole("link", { name: "Open on GitHub" })).toBeNull();
    expect(button("Copy text")).toBeTruthy();
    expect(dialogText()).toContain("Check the text, then copy it into your tracker.");
    expect(dialogText()).not.toContain("open it on GitHub");
    expect(dialogText()).toContain(
      "This study's repository isn't on GitHub, so the issue can't be filled in for you. Copy the text and paste it into a new issue there.",
    );
    const repo = screen.getByRole("link", { name: "Open the repository" });
    expect(repo.getAttribute("href")).toBe("https://gitlab.com/acme/ticket-app");
    expect(repo.getAttribute("rel")).toBe("noopener noreferrer");
    expect(preview().textContent).toBe(issueText(buildIssueDraft(facts(), [])));
    expect(field().placeholder).toBe("https://");
  });

  it("says how to add a repository when there is none", () => {
    open({ repoUrl: null });
    expect(dialogText()).toContain(
      "This study has no repository link yet. Add one on the study's Edit tab, or copy the text into any issue tracker.",
    );
  });

  it.each([
    [
      "https://github.com/acme",
      "The repository link points to a GitHub account, not to one repository. On the study's Edit tab, change it to an address like https://github.com/acme/ticket-app.",
    ],
    [
      "our repo",
      "The repository link isn't a web address. Fix it on the study's Edit tab, or copy the text into your tracker.",
    ],
  ])("says how to fix %s", (repoUrl, sentence) => {
    open({ repoUrl });
    expect(dialogText()).toContain(sentence);
    expect(screen.queryByRole("link", { name: "Open on GitHub" })).toBeNull();
  });
});

describe("copying", () => {
  it("copies the text", async () => {
    open();
    fireEvent.click(button("Copy text"));
    expect(writeText).toHaveBeenCalledWith(issueText(githubIssue(target, facts(), []).draft));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Copied"));
  });

  it("says how to copy by hand when the browser refuses", async () => {
    writeText.mockRejectedValue(new Error("denied"));
    open();
    fireEvent.click(button("Copy text"));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("Couldn't copy. Select the text above and copy it yourself."),
    );
  });
});

describe("the issue's address", () => {
  it.each([
    [
      "refuses the address of the new-issue form",
      `${REPO}/issues/new?title=x`,
      "That's the address of the form, not of an issue. Submit the issue on GitHub first, then copy its address.",
    ],
    ["refuses a page that is not an issue", REPO, "That isn't an issue's address. It should end in /issues/ and a number."],
    ["refuses an address without https", "acme/ticket-app#12", "Paste the full address, starting with https://."],
    ["refuses an address that is too long", `https://${"a".repeat(500)}`, "That address is too long to be an issue link."],
    ["says what to do when the field is empty", " ", "Paste the issue's address here first."],
  ])("%s", (_name, address, sentence) => {
    open();
    expect(field().getAttribute("aria-invalid")).toBeNull();
    link(address);
    expect(onSaveLink).not.toHaveBeenCalled();
    const error = screen.getByRole("alert");
    expect(error.textContent).toBe(sentence);
    expect(field().getAttribute("aria-invalid")).toBe("true");
    expect(field().getAttribute("aria-describedby")?.split(" ")).toContain(error.id);
    expect(document.activeElement).toBe(field());

    fireEvent.change(field(), { target: { value: "https://" } });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(field().getAttribute("aria-invalid")).toBeNull();
  });

  it("links a pasted issue", () => {
    open();
    expect(field().placeholder).toBe(ISSUE);
    link(ISSUE);
    expect(onSaveLink).toHaveBeenCalledExactlyOnceWith(ISSUE);
  });

  it("does nothing on a second press while saving, and keeps the focus", () => {
    const view = open();
    fireEvent.change(field(), { target: { value: ISSUE } });
    button("Link issue").focus();
    view.rerender(element({ saving: true }));
    expect(document.activeElement).toBe(button("Link issue"));
    expect(button("Link issue").getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(button("Link issue"));
    expect(onSaveLink).not.toHaveBeenCalled();
    // A save that failed: the address is still there to try again.
    view.rerender(element());
    expect(field().value).toBe(ISSUE);
  });

  it("does not remove twice while saving", () => {
    open({ linkedUrl: ISSUE, saving: true });
    fireEvent.click(button("Remove link"));
    expect(onSaveLink).not.toHaveBeenCalled();
  });

  it("a linked problem shows its issue and can be unlinked", () => {
    render(element({ linkedUrl: ISSUE }));
    const issue = screen.getByRole("link", { name: "Issue #12" });
    expect(issue.getAttribute("href")).toBe(ISSUE);
    expect(issue.getAttribute("target")).toBe("_blank");
    expect(issue.getAttribute("rel")).toBe("noopener noreferrer");
    fireEvent.click(button(MANAGE));
    expect(dialogText()).toContain("Linked to Issue #12.");
    fireEvent.click(button("Remove link"));
    expect(onSaveLink).toHaveBeenCalledExactlyOnceWith(null);
  });

  it("names the repository of an issue kept somewhere else", () => {
    render(element({ linkedUrl: "https://github.com/acme/design/issues/3" }));
    expect(screen.getByRole("link", { name: "Issue acme/design#3" })).toBeTruthy();
  });

  it("still shows a link kept before the study's repository changed", () => {
    const old = "https://gitlab.com/acme/ticket-app/-/issues/7";
    render(element({ linkedUrl: old }));
    expect(screen.getByRole("link", { name: "Issue" }).getAttribute("href")).toBe(old);
  });

  it.each([
    ["GitHub", REPO],
    ["another host", "https://gitlab.com/acme/ticket-app"],
    ["no repository", null],
  ])("never shows a stored user name, with %s", (_name, repoUrl) => {
    render(element({ repoUrl, linkedUrl: "https://github.com@evil.example/acme/ticket-app/issues/12" }));
    expect(screen.getByRole("link", { name: "Issue" }).getAttribute("href")).toBe(
      "https://evil.example/acme/ticket-app/issues/12",
    );
  });

  it("says it is linked to an issue when there is no number", () => {
    open({ linkedUrl: "https://gitlab.com/acme/ticket-app/-/issues/7" });
    expect(screen.getByRole("status").textContent).toBe("Linked to an issue.");
  });

  it("says so when the address is the one already linked", () => {
    open({ linkedUrl: ISSUE });
    link(`${REPO}/issues/12#issuecomment-1`);
    expect(screen.getByRole("alert").textContent).toBe("This problem is already linked to that issue.");
    expect(onSaveLink).not.toHaveBeenCalled();
  });

  it("announces the same refusal again", () => {
    open();
    link(REPO);
    const first = screen.getByRole("alert");
    fireEvent.click(button("Link issue"));
    const second = screen.getByRole("alert");
    expect(second.textContent).toBe(first.textContent);
    expect(second).not.toBe(first);
  });

  it("saves once when pressed twice before the save shows", () => {
    open();
    link(ISSUE);
    fireEvent.click(button("Link issue"));
    expect(onSaveLink).toHaveBeenCalledTimes(1);
  });

  it("removes once when pressed twice before the save shows", () => {
    open({ linkedUrl: ISSUE });
    fireEvent.click(button("Remove link"));
    fireEvent.click(button("Remove link"));
    expect(onSaveLink).toHaveBeenCalledTimes(1);
  });

  it("can be tried again after a save that failed", () => {
    const view = open();
    link(ISSUE);
    view.rerender(element({ saving: true }));
    view.rerender(element());
    fireEvent.click(button("Link issue"));
    expect(onSaveLink).toHaveBeenCalledTimes(2);
  });

  it("starts empty when it is closed and opened again", () => {
    open();
    link(REPO);
    fireEvent.click(button("Close"));
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(button("Open issue"));
    expect(field().value).toBe("");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("keeps what is being typed when someone else changes the link", () => {
    const view = open();
    fireEvent.change(field(), { target: { value: `${REPO}/iss` } });
    view.rerender(element({ linkedUrl: ISSUE }));
    expect(screen.getByRole("status").textContent).toBe("Linked to Issue #12.");
    expect(field().value).toBe(`${REPO}/iss`);
    view.rerender(element({ linkedUrl: null }));
    expect(field().value).toBe(`${REPO}/iss`);
  });

  it.each(["javascript:alert(1)", "data:text/html,x", "https://", "http://github.com/acme/ticket-app/issues/12", "nonsense"])(
    "shows no link for a stored %s, which can still be removed",
    (stored) => {
      open({ linkedUrl: stored });
      expect(screen.queryByRole("link", { name: /^Issue/, hidden: true })).toBeNull();
      fireEvent.click(button("Remove link"));
      expect(onSaveLink).toHaveBeenCalledWith(null);
    },
  );
});

describe("waiting for the participants", () => {
  const REASON = "Reading the participants' names, so they can be kept out";

  it("does not open from Open issue until the reason is gone, and keeps the focus", async () => {
    const view = render(element({ disabledReason: REASON }));
    expect(button("Open issue").getAttribute("aria-disabled")).toBe("true");
    act(() => button("Open issue").focus());
    expect((await screen.findByRole("tooltip")).textContent).toBe(REASON);
    fireEvent.click(button("Open issue"));
    expect(screen.queryByRole("dialog")).toBeNull();

    view.rerender(element({ disabledReason: null }));
    expect(document.activeElement).toBe(button("Open issue"));
    expect(button("Open issue").getAttribute("aria-disabled")).toBeNull();
    fireEvent.click(button("Open issue"));
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("keeps the link to the issue while its change button waits", async () => {
    render(element({ linkedUrl: ISSUE, disabledReason: REASON }));
    expect(screen.getByRole("link", { name: "Issue #12" }).getAttribute("href")).toBe(ISSUE);
    expect(button(MANAGE).getAttribute("aria-disabled")).toBe("true");
    act(() => button(MANAGE).focus());
    expect((await screen.findByRole("tooltip")).textContent).toBe(REASON);
    fireEvent.click(button(MANAGE));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("takes the text and the ways to send it out of a dialog already open", () => {
    const view = open();
    expect(preview()).toBeTruthy();

    view.rerender(element({ disabledReason: REASON }));
    expect(screen.queryByRole("region", { name: "What will be sent" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Open on GitHub" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Copy text" })).toBeNull();
    expect(dialogText()).toContain(REASON);
    expect(dialogText()).not.toContain(facts().title);
    // An issue submitted before can still be linked.
    expect(field()).toBeTruthy();

    view.rerender(element({ disabledReason: null }));
    expect(preview()).toBeTruthy();
    expect(dialogText()).not.toContain(REASON);
  });

  it("asks for the names again each time it opens, and not when it closes", () => {
    const onOpen = vi.fn();
    open({ onOpen });
    expect(onOpen).toHaveBeenCalledTimes(1);
    fireEvent.click(button("Close"));
    expect(onOpen).toHaveBeenCalledTimes(1);
    fireEvent.click(button("Open issue"));
    expect(onOpen).toHaveBeenCalledTimes(2);
  });

  it("can try again from inside the dialog, and keeps the button while it does", () => {
    const run = vi.fn();
    const view = open();
    view.rerender(element({ disabledReason: "It failed.", retry: { waiting: false, run } }));
    const again = button("Try again");
    again.focus();
    fireEvent.click(again);
    expect(run).toHaveBeenCalledTimes(1);
    view.rerender(element({ disabledReason: REASON, retry: { waiting: true, run } }));
    expect(document.activeElement).toBe(again);
    fireEvent.click(again);
    expect(run).toHaveBeenCalledTimes(1);
    view.rerender(element());
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("keeps a typed address while the text is away, as on coming back from GitHub", () => {
    const view = open();
    fireEvent.change(field(), { target: { value: ISSUE } });
    view.rerender(element({ disabledReason: REASON }));
    view.rerender(element({ disabledReason: null }));
    expect(field().value).toBe(ISSUE);
  });
});

it("keeps Close out of the part that scrolls", () => {
  open();
  const scrolls = preview().closest(".overflow-y-auto")!;
  expect(scrolls.contains(field())).toBe(true);
  expect(scrolls.contains(button("Close"))).toBe(false);
});

describe("where the keyboard is", () => {
  // Safari leaves the focus on the page when a button is clicked.
  it("starts at the text, not at the address field, however the dialog was opened", () => {
    render(element());
    expect(document.activeElement).toBe(document.body);
    fireEvent.click(button("Open issue"));
    expect(document.activeElement).toBe(preview());
  });

  it("stays on the button after linking, and goes to what replaced the opener on closing", async () => {
    render(<Kept start={null} />);
    fireEvent.click(button("Open issue"));
    fireEvent.change(field(), { target: { value: ISSUE } });
    button("Link issue").focus();
    fireEvent.click(button("Link issue"));
    expect(within(screen.getByRole("status")).getByText("Linked to Issue #12.")).toBeTruthy();
    expect(document.activeElement).toBe(button("Link issue"));
    expect(field().value).toBe("");

    fireEvent.click(button("Close"));
    await waitFor(() => expect(document.activeElement).toBe(button(MANAGE)));
  });

  it("goes to the address field after removing, and to the opener on closing", async () => {
    render(<Kept start={ISSUE} />);
    fireEvent.click(button(MANAGE));
    button("Remove link").focus();
    fireEvent.click(button("Remove link"));
    expect(screen.getByRole("status").textContent).toBe("Link removed.");
    expect(document.activeElement).toBe(field());

    fireEvent.click(button("Close"));
    await waitFor(() => expect(document.activeElement).toBe(button("Open issue")));
  });
});
