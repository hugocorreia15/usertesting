import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, hash, children }: { to: string; hash?: string; children: React.ReactNode }) => (
    <a href={`${to}#${hash}`}>{children}</a>
  ),
}));

import { HelpLink } from "../help-link";

afterEach(cleanup);

describe("HelpLink", () => {
  it("names the section without its number and opens it", () => {
    render(<HelpLink section="templates" />);
    const link = screen.getByRole("link", { name: "Help: Creating Templates" });
    expect(link.getAttribute("href")).toBe("/help#templates");
  });
});
