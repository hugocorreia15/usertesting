import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, hash, search, children }: { to: string; hash?: string; search?: object; children: React.ReactNode }) => (
    <a href={to} data-to={to} data-hash={hash} data-search={JSON.stringify(search)}>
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

describe("NoParticipantsHint", () => {
  it("comes back to New session after adding a participant", () => {
    render(<NoParticipantsHint templateId="t1" />);
    const a = screen.getByRole("link", { name: "Add a participant" });
    expect([a.dataset.to, JSON.parse(a.dataset.search!)]).toEqual(["/participants/new", { next: "session", templateId: "t1" }]);
  });
});
