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

import { TemplatesEmpty } from "../templates-empty";

afterEach(cleanup);

describe("TemplatesEmpty", () => {
  it("offers a new template and the example when there are no templates", () => {
    render(<TemplatesEmpty studentWaiting={false} />);
    expect(screen.getByRole("link", { name: "New template" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Copy the example" })).toBeTruthy();
    expect(screen.queryByText(/Your instructor/)).toBeNull();
  });

  it("tells a student without a project that one is coming", () => {
    render(<TemplatesEmpty studentWaiting />);
    expect(screen.getByText(/Your instructor has not given you a project yet/)).toBeTruthy();
  });
});
