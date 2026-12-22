import type { ReactNode } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ClassOverview } from "../class-overview";
import type { ProjectStatus } from "@/lib/class-overview";

const project: ProjectStatus = {
  templateId: "p",
  name: "Transit ticket app",
  groupName: null,
  students: [],
  repoUrl: null,
  inspection: { state: "none" },
  protocolWarnings: 0,
  review: { mode: "off", status: "draft" },
  sessions: { completed: 2, pilots: 0, open: 0, lastCompletedAt: null },
  consent: { done: 2, of: 2 },
  counterbalanced: { done: 0, of: 2, applicable: false },
  coRated: { done: 0, of: 2, meanKappa: null },
  observed: { done: 0, of: 2 },
  reflected: { done: 2, of: 2 },
  reviewed: { done: 1, of: 2 },
  waitingForReply: ["s9"],
  attention: [{ level: "action", text: "1 session waiting for your reply", sessionId: "s9" }],
};

vi.mock("@/hooks/use-class-overview", () => ({
  useClassOverview: () => ({
    data: {
      projects: [project],
      summary: {
        projects: 1,
        awaitingReview: 0,
        noSessions: 0,
        withWarnings: 0,
        consentGaps: 0,
        repliesWaiting: 1,
      },
    },
    isLoading: false,
    error: null,
  }),
}));

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, params }: { children: ReactNode; params?: { sessionId?: string } }) => (
    <a href="#" data-session={params?.sessionId}>
      {children}
    </a>
  ),
}));

// jsdom has no ResizeObserver; the tooltip's positioning uses one.
beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

describe("ClassOverview", () => {
  afterEach(cleanup);

  it("has a Reviewed column that says what it counts", async () => {
    render(<ClassOverview orgId="org" />);
    fireEvent.focus(screen.getByText("Reviewed"));
    expect(
      (await screen.findAllByText("Completed sessions an instructor has given a decision on.")).length,
    ).toBeGreaterThan(0);
    const headers = screen.getAllByRole("columnheader").map((h) => h.textContent);
    expect(headers.indexOf("Reviewed")).toBe(headers.indexOf("Sessions") + 1);
    expect(screen.getAllByRole("cell")[headers.indexOf("Reviewed")].textContent).toBe("1/2");
  });

  it("links the waiting line to the session", () => {
    render(<ClassOverview orgId="org" />);
    const link = screen.getByRole("link", { name: "1 session waiting for your reply" });
    expect(link.getAttribute("data-session")).toBe("s9");
  });

  it("counts the projects with a session waiting in the summary", () => {
    render(<ClassOverview orgId="org" />);
    expect(screen.getByText("1 with a session waiting for your reply")).toBeTruthy();
  });
});
