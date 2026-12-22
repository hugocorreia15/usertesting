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

describe("NoParticipantsHint", () => {
  it("comes back to New session after adding a participant", () => {
    render(<NoParticipantsHint templateId="t1" />);
    const a = screen.getByRole("link", { name: "Add a participant" });
    expect([a.dataset.to, JSON.parse(a.dataset.search!)]).toEqual(["/participants/new", { next: "session", templateId: "t1" }]);
  });
});
