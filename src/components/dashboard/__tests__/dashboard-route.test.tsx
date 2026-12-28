import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentType } from "react";
import { planFirstSteps } from "@/lib/first-steps";

/**
 * The dashboard with every read faked. The first steps hook is faked too, with
 * real state for Hide, so that the card leaves the page as it does in the app.
 */
const h = vi.hoisted(() => ({
  user: { id: "u1" } as { id: string } | null,
  sessions: {} as Record<string, unknown>,
  steps: {
    plan: undefined as unknown,
    loading: false,
    hidden: false,
  },
}));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: object) => ({ options }),
  Link: ({ to, children }: { to: string; children: React.ReactNode }) => <a href={to}>{children}</a>,
  useLocation: ({ select }: { select: (l: { hash: string }) => unknown }) => select({ hash: "" }),
  useNavigate: () => vi.fn(),
}));
vi.mock("@/components/layout/page-wrapper", () => ({
  PageWrapper: ({ title, children }: { title: string; children: React.ReactNode }) => (
    <main>
      <h1>{title}</h1>
      {children}
    </main>
  ),
}));
vi.mock("@/components/sessions/session-row", () => ({
  SessionRow: ({ session }: { session: { id: string } }) => <li>{session.id}</li>,
  SessionRowsLoading: () => <p>Loading the sessions</p>,
}));
vi.mock("@/components/templates/copy-example-button", () => ({
  CopyExampleButton: () => <button type="button">Copy the example</button>,
}));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
const visitor = vi.hoisted(() => ({ signedOut: false }));
vi.mock("@/hooks/use-signed-out", () => ({ useSignedOut: () => visitor.signedOut }));
vi.mock("@/components/landing/landing-page", () => ({ LandingPage: () => <p>What Avalux is</p> }));
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ user: h.user }) }));
vi.mock("@/hooks/use-templates", () => ({ useTemplates: () => ({ data: [] }) }));
vi.mock("@/hooks/use-participants", () => ({ useParticipants: () => ({ data: [] }) }));
vi.mock("@/hooks/use-participant-sessions", () => ({ useParticipantSessions: () => ({ data: [] }) }));
vi.mock("@/hooks/use-session-tapes", () => ({
  useAverageSus: () => ({ data: null, isPending: false, isError: false }),
  useSessionTapes: () => ({ data: {} }),
}));
vi.mock("@/hooks/use-sessions", () => ({ useSessions: () => h.sessions }));
vi.mock("@/hooks/use-first-steps", async () => {
  const { useState } = await import("react");
  return {
    useFirstSteps: () => {
      const [hidden, setHidden] = useState(h.steps.hidden);
      return {
        plan: h.steps.plan,
        loading: h.steps.loading,
        hidden,
        hide: () => setHidden(true),
        show: () => setHidden(false),
      };
    },
  };
});

import { Route } from "@/routes/index";

const Dashboard = (Route as unknown as { options: { component: ComponentType } }).options.component;

const fresh = planFirstSteps({ userId: "u1", templates: [], sessions: [], invitations: [], memberships: [] });
const loaded = (data: unknown[]) => ({ data, isPending: false, isError: false });

beforeEach(() => {
  h.user = { id: "u1" };
  h.sessions = loaded([]);
  h.steps = { plan: undefined, loading: false, hidden: false };
});
afterEach(cleanup);

describe("the dashboard's Recent sessions card", () => {
  // Important 1 of the Task 5 review: a new account saw "No sessions yet" and
  // "New Template" until the first steps arrived and took their place.
  it("stays loading, not empty, while the first steps are still worked out", () => {
    h.steps.loading = true;
    render(<Dashboard />);
    expect(screen.getByText("Loading the sessions")).toBeTruthy();
    expect(screen.queryByText("No sessions yet")).toBeNull();
  });

  it("is empty at once for an account that hid the steps", () => {
    h.steps = { plan: undefined, loading: true, hidden: true };
    render(<Dashboard />);
    expect(screen.getByText("No sessions yet")).toBeTruthy();
    expect(screen.queryByText("Loading the sessions")).toBeNull();
  });

  it("still says when the sessions could not be read", () => {
    h.sessions = { data: undefined, isPending: false, isError: true };
    render(<Dashboard />);
    expect(screen.getByText(/The sessions could not be read/)).toBeTruthy();
  });

  it("gives way to the first steps while there is no session", () => {
    h.steps.plan = fresh;
    render(<Dashboard />);
    expect(screen.getByRole("heading", { name: "First steps" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Recent sessions" })).toBeNull();
  });
});

describe("hiding the first steps on the dashboard", () => {
  // Important 2 of the Task 5 review: the focused button left with the card,
  // and focus fell to the page's body.
  it("moves focus to the totals, which stay on the page", () => {
    h.steps.plan = fresh;
    render(<Dashboard />);
    const hide = screen.getByRole("button", { name: "Hide these steps" });
    hide.focus();
    fireEvent.click(hide);
    expect(screen.queryByRole("heading", { name: "First steps" })).toBeNull();
    const focused = document.activeElement as HTMLElement;
    expect(focused).not.toBe(document.body);
    expect(focused.textContent).toContain("Sessions completed");
    expect(focused.getAttribute("tabindex")).toBe("-1");
  });
});

describe("the front page", () => {
  afterEach(() => {
    visitor.signedOut = false;
  });

  it("takes the dashboard's place for someone without an account", () => {
    visitor.signedOut = true;
    render(<Dashboard />);
    expect(screen.getByText("What Avalux is")).toBeTruthy();
    expect(screen.queryByText("Recent sessions")).toBeNull();
  });
});
