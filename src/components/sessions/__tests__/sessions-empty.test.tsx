import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, hash, params, search, children }: { to: string; hash?: string; params?: object; search?: object; children: React.ReactNode }) => (
    <a href={to} data-to={to} data-hash={hash} data-params={JSON.stringify(params)} data-search={JSON.stringify(search)}>
      {children}
    </a>
  ),
  useNavigate: () => () => {},
}));
vi.mock("@/components/templates/copy-example-button", () => ({
  CopyExampleButton: () => <button type="button">Copy the example</button>,
}));

import { NoParticipantsHint } from "../no-participants-hint";
import { SessionsEmpty } from "../sessions-empty";

afterEach(cleanup);

describe("SessionsEmpty", () => {
  it("sends someone without a ready template to write one first", () => {
    render(<SessionsEmpty ready={null} />);
    expect(screen.getByRole("link", { name: "New template" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "New session" })).toBeNull();
  });

  it("opens New session on the ready template", () => {
    render(<SessionsEmpty ready={{ id: "t1" }} />);
    expect(JSON.parse(screen.getByRole("link", { name: "New session" }).dataset.search!)).toEqual({ templateId: "t1" });
    expect(screen.queryByRole("link", { name: "New template" })).toBeNull();
  });
});

describe("SessionsEmpty for a student", () => {
  const none = () => {
    expect(screen.queryByRole("link", { name: "New template" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Copy the example" })).toBeNull();
  };

  it("says a project is coming, with nothing to press", () => {
    render(<SessionsEmpty ready={null} student={{ project: null }} />);
    expect(screen.getByText(/Your instructor has not given you a project yet; it appears in Templates/)).toBeTruthy();
    none();
    expect(screen.getAllByRole("link").map((a) => a.textContent)).toEqual(["Help: Creating Sessions"]);
  });

  it("opens the project that has no tasks yet on its Edit tab", () => {
    render(<SessionsEmpty ready={null} student={{ project: { id: "p1" } }} />);
    expect(screen.getByText(/Add the tasks to your project first/)).toBeTruthy();
    const a = screen.getByRole("link", { name: "Open the project" });
    expect([a.dataset.to, JSON.parse(a.dataset.params!), JSON.parse(a.dataset.search!)]).toEqual([
      "/templates/$templateId",
      { templateId: "p1" },
      { tab: "edit" },
    ]);
    none();
  });

  it("opens New session on a ready project", () => {
    render(<SessionsEmpty ready={{ id: "p1" }} student={{ project: { id: "p1" } }} />);
    expect(JSON.parse(screen.getByRole("link", { name: "New session" }).dataset.search!)).toEqual({ templateId: "p1" });
    expect(screen.queryByRole("link", { name: "Open the project" })).toBeNull();
    none();
  });
});

describe("SessionsEmpty while a project waits for approval", () => {
  const gated = { id: "p1", review_mode: "required" as const, review_status: "submitted" as const };

  it("says links wait for approval, and still offers New session", () => {
    render(<SessionsEmpty ready={gated} student={{ project: { id: "p1" } }} />);
    expect(
      screen.getByText(/Until your project is approved, links cannot be sent and sessions you run are recorded as pilots\./),
    ).toBeTruthy();
    expect(screen.queryByText(/send a link/)).toBeNull();
    expect(screen.getByRole("link", { name: "New session" })).toBeTruthy();
  });

  it("offers a link once the project is approved", () => {
    render(<SessionsEmpty ready={{ ...gated, review_status: "approved" }} student={{ project: { id: "p1" } }} />);
    expect(screen.getByText(/send a link/)).toBeTruthy();
  });

  it("does not apply to someone who is not a student", () => {
    render(<SessionsEmpty ready={gated} />);
    expect(screen.getByText(/send a link/)).toBeTruthy();
  });
});

describe("NoParticipantsHint", () => {
  it("does not suggest a link while links are not allowed", () => {
    render(<NoParticipantsHint templateId="t1" linksAllowed={false} />);
    const hint = screen.getByRole("link", { name: "Add a participant" }).closest("p")!;
    expect(hint.textContent).toBe("No participants yet. Add a participant");
  });

  it("comes back to New session after adding a participant", () => {
    render(<NoParticipantsHint templateId="t1" />);
    const a = screen.getByRole("link", { name: "Add a participant" });
    expect([a.dataset.to, JSON.parse(a.dataset.search!)]).toEqual(["/participants/new", { next: "session", templateId: "t1" }]);
  });
});
