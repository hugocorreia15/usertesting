import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentType, ReactNode } from "react";
import { TooltipProvider } from "@/components/ui/tooltip";

/**
 * The sessions list: what a row offers to whoever reads it. The study is
 * invented: a thermostat app, run by Bruno Costa.
 */
const { world } = vi.hoisted(() => ({ world: { userId: "u-bruno" } }));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
  Link: ({ children }: { children?: ReactNode }) => <a href="/">{children}</a>,
  useNavigate: () => vi.fn(),
}));
vi.mock("@/components/layout/page-wrapper", () => ({
  PageWrapper: ({ children }: { children: ReactNode }) => <main>{children}</main>,
}));
vi.mock("@/components/layout/page-switch", () => ({ SessionPages: () => null }));
vi.mock("@/components/sessions/session-row", () => ({
  SessionRow: ({ actions }: { actions: ReactNode }) => <li>{actions}</li>,
  SessionRowsLoading: () => null,
}));
vi.mock("@/hooks/use-sessions", () => ({
  useSessions: () => ({
    data: [
      {
        id: "s1",
        user_id: "u-bruno",
        status: "planned",
        created_at: "2026-03-12T10:00:00.000Z",
        started_at: null,
        completed_at: null,
        evaluator_name: "Bruno Costa",
        templates: { name: "Thermostat app" },
        participants: { name: "Rita Fernandes", is_anonymous: false },
      },
    ],
    isError: false,
  }),
  useSessionsRealtime: () => {},
  useDeleteSession: () => ({ mutate: () => {} }),
}));
vi.mock("@/hooks/use-session-review", () => ({
  useReviewAtStake: () => ({ data: { posts: 0, decision: null }, isFetching: false, isError: false }),
}));
vi.mock("@/hooks/use-session-tapes", () => ({ useSessionTapes: () => ({ data: {} }) }));
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ user: { id: world.userId } }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { Route } from "@/routes/sessions/index";

const Page = (Route as unknown as { options: { component: ComponentType } }).options.component;

const rowMenu = () => {
  render(
    <TooltipProvider>
      <Page />
    </TooltipProvider>,
  );
  // Radix menus open from the keyboard in jsdom; a bare click does nothing.
  fireEvent.keyDown(screen.getByRole("button", { name: "Actions for Rita Fernandes" }), {
    key: "Enter",
  });
  return screen.getAllByRole("menuitem").map((item) => item.textContent);
};

afterEach(() => {
  cleanup();
  world.userId = "u-bruno";
});

describe("a row of the sessions list", () => {
  it("offers the person who ran the session Run, Open and Delete", () => {
    expect(rowMenu()).toEqual(["Run", "Open", "Delete"]);
  });

  it("asks before deleting, and names whose session it is", () => {
    rowMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    expect(screen.getByRole("dialog", { name: "Delete Session" }).textContent).toContain(
      "delete the session of Rita Fernandes",
    );
  });

  it("offers anyone else only Open", () => {
    // Only the owner can delete a session on the server.
    world.userId = "u-dana";
    expect(rowMenu()).toEqual(["Open"]);
  });
});
