import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type { ComponentType } from "react";

/** New session reached back from "Add a participant", with both ids in the URL. */
const h = vi.hoisted(() => ({
  search: {} as { templateId?: string; participantId?: string },
  participants: undefined as { id: string; name: string }[] | undefined,
  fetching: false,
}));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: object) => ({ options, useSearch: () => h.search }),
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
vi.mock("@/components/sessions/task-selector", () => ({ TaskSelector: () => null }));
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ user: { id: "u1", email: "eva@example.test" } }) }));
vi.mock("@/hooks/use-orgs", () => ({ useMyOrgs: () => ({ data: [] }) }));
vi.mock("@/hooks/use-participants", () => ({
  useParticipants: () => ({ data: h.participants, isFetching: h.fetching }),
}));
vi.mock("@/hooks/use-sessions", () => ({ useCreateSession: () => ({ isPending: false }) }));
vi.mock("@/hooks/use-invitations", () => ({ useCreateInvitation: () => ({ isPending: false }) }));
vi.mock("@/hooks/use-templates", () => {
  const template = { id: "t1", name: "Ticket app", org_id: null, template_tasks: [{ id: "k1" }] };
  return {
    useTemplates: () => ({ data: [template] }),
    useTemplate: (id?: string) => ({ data: id ? template : undefined }),
  };
});

import { Route } from "@/routes/sessions/new";

const options = (Route as unknown as {
  options: { component: ComponentType; validateSearch: (s: Record<string, unknown>) => object };
}).options;
const NewSession = options.component;
const start = () => screen.getByRole("button", { name: /Start Live Session/ }) as HTMLButtonElement;

beforeEach(() => {
  h.search = { templateId: "t1", participantId: "p1" };
  h.participants = [{ id: "p1", name: "Sam Invented" }];
  h.fetching = false;
});
afterEach(cleanup);

describe("New session with a participant in the URL", () => {
  it("keeps the id from the search", () => {
    expect(options.validateSearch({ templateId: "t1", participantId: "p1" })).toEqual({
      templateId: "t1",
      participantId: "p1",
    });
  });

  it("chooses that participant", () => {
    render(<NewSession />);
    expect(start().disabled).toBe(false);
  });

  // Just added: the cached list is still the empty one while it is read again.
  it("chooses them once the list has them, without saying there is nobody", () => {
    h.participants = [];
    h.fetching = true;
    const view = render(<NewSession />);
    expect(start().disabled).toBe(true);
    expect(screen.queryByRole("link", { name: "Add a participant" })).toBeNull();
    h.fetching = false;
    h.participants = [{ id: "p1", name: "Sam Invented" }];
    view.rerender(<NewSession />);
    expect(start().disabled).toBe(false);
  });

  it("ignores an id that is not in the list", () => {
    h.search.participantId = "someone-else";
    render(<NewSession />);
    expect(start().disabled).toBe(true);
    expect(screen.queryByRole("link", { name: "Add a participant" })).toBeNull();
  });

  it("points to adding a participant when there is none, keeping the template", () => {
    h.search = { templateId: "t1" };
    h.participants = [];
    render(<NewSession />);
    expect(screen.getByRole("link", { name: "Add a participant" }).dataset.search).toBe(
      JSON.stringify({ next: "session", templateId: "t1" }),
    );
  });
});
