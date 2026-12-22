import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type { ComponentType } from "react";

/**
 * The empty lists while the first steps are still worked out: they keep their
 * loading look, so a next step that turns out to be wrong is never shown.
 */
const h = vi.hoisted(() => ({
  steps: { plan: undefined as unknown, loading: false },
}));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: object) => ({ options }),
  Link: ({ to, search, children }: { to: string; search?: object; children: React.ReactNode }) => (
    <a href={to} data-search={JSON.stringify(search)}>
      {children}
    </a>
  ),
  useNavigate: () => () => {},
}));
vi.mock("@/components/layout/page-wrapper", () => ({
  PageWrapper: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
}));
vi.mock("@/components/layout/page-switch", () => ({ SessionPages: () => null, TemplatePages: () => null }));
vi.mock("@/components/sessions/session-row", () => ({
  SessionRow: () => null,
  SessionRowsLoading: () => <p>Loading the sessions</p>,
}));
vi.mock("@/components/templates/copy-example-button", () => ({
  CopyExampleButton: () => <button type="button">Copy the example</button>,
}));
vi.mock("@/lib/supabase", () => ({ supabase: {} }));
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ user: { id: "u1" } }) }));
vi.mock("@/hooks/use-first-steps", () => ({ useFirstSteps: () => h.steps }));
vi.mock("@/hooks/use-session-tapes", () => ({ useSessionTapes: () => ({ data: {} }) }));
vi.mock("@/hooks/use-sessions", () => ({
  useSessions: () => ({ data: [], isError: false }),
  useSessionsRealtime: () => {},
  useDeleteSession: () => ({ mutate: vi.fn() }),
  fetchSessionsWithRelations: vi.fn(),
}));
vi.mock("@/hooks/use-templates", () => ({
  useTemplates: () => ({ data: [], isLoading: false }),
  useMyTemplates: () => ({ data: [], isLoading: false }),
  useDeleteTemplate: () => ({ mutate: vi.fn() }),
  useDuplicateTemplate: () => ({ mutate: vi.fn() }),
  templateCounts: vi.fn(),
}));

import { Route as Sessions } from "@/routes/sessions/index";
import { Route as AllTemplates } from "@/routes/templates/index";
import { Route as MyTemplates } from "@/routes/my-templates/index";

const page = (route: unknown) => (route as { options: { component: ComponentType } }).options.component;
const SessionsPage = page(Sessions);

beforeEach(() => {
  h.steps = { plan: undefined, loading: false };
});
afterEach(cleanup);

const readyPlan = {
  audience: "evaluator",
  orgName: null,
  steps: [{ id: "protocol", state: "done", thing: "templates", template: { id: "t1" } }],
};
const waitingPlan = {
  audience: "student",
  orgName: "Interaction Design 2027",
  steps: [{ id: "project", state: "current", thing: "templates", variant: "waiting" }],
};

describe("the empty session list", () => {
  it("stays loading while the first steps are still worked out", () => {
    h.steps.loading = true;
    render(<SessionsPage />);
    expect(screen.getByText("Loading the sessions")).toBeTruthy();
    expect(screen.queryByText("No sessions yet")).toBeNull();
    expect(screen.queryByText("No session matches")).toBeNull();
  });

  it("says to write a template first when the plan could not be read", () => {
    render(<SessionsPage />);
    expect(screen.getByRole("link", { name: "New template" })).toBeTruthy();
    expect(screen.queryByText("Loading the sessions")).toBeNull();
  });

  it("starts New session from the ready template", () => {
    h.steps.plan = readyPlan;
    render(<SessionsPage />);
    const links = screen.getAllByRole("link", { name: "New session" });
    expect(links.map((a) => a.dataset.search)).toContain(JSON.stringify({ templateId: "t1" }));
  });
});

describe("the empty session list of a student", () => {
  it("does not send one without a project to write a template", () => {
    h.steps.plan = waitingPlan;
    render(<SessionsPage />);
    expect(screen.getByText(/Your instructor has not given you a project yet/)).toBeTruthy();
    expect(screen.queryByRole("link", { name: "New template" })).toBeNull();
  });
});

describe.each([
  ["All Templates", page(AllTemplates)],
  ["My Templates", page(MyTemplates)],
])("the empty list in %s", (_name, Page) => {
  it("stays loading while the first steps are still worked out", () => {
    h.steps.loading = true;
    render(<Page />);
    expect(screen.getByText("Loading...")).toBeTruthy();
    expect(screen.queryByText("No templates yet")).toBeNull();
  });

  it("is the plain empty state when the plan could not be read", () => {
    render(<Page />);
    expect(screen.getByRole("button", { name: "Copy the example" })).toBeTruthy();
    expect(screen.queryByText(/Your instructor/)).toBeNull();
  });

  it("tells a waiting student that a project is coming", () => {
    h.steps.plan = waitingPlan;
    render(<Page />);
    expect(screen.getByText(/Your instructor has not given you a project yet/)).toBeTruthy();
  });
});
