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

import { EmptyState } from "../empty-state";

afterEach(cleanup);

describe("EmptyState", () => {
  it("links an empty state to its help section by name", () => {
    render(<EmptyState title="x" description="y" help="templates" />);
    const a = screen.getByRole("link", { name: "Help: Creating Templates" });
    expect([a.dataset.to, a.dataset.hash]).toEqual(["/help", "templates"]);
  });
});
