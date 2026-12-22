import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentType, ReactNode } from "react";

/**
 * New session, and the templates a person can see but not run (migration 067):
 * the database also lets them read a study they only took part in.
 */
const h = vi.hoisted(() => ({
  search: {} as { templateId?: string; participantId?: string },
  templates: [] as Record<string, unknown>[],
  orgs: undefined as object[] | undefined,
  create: vi.fn(),
  invite: vi.fn(),
  error: vi.fn(),
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: h.error } }));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: object) => ({ options, useSearch: () => h.search }),
  Link: ({ children }: { children: ReactNode }) => <a href="#x">{children}</a>,
  useNavigate: () => () => {},
}));
vi.mock("@/components/layout/page-wrapper", () => ({
  PageWrapper: ({ children }: { children: ReactNode }) => <main>{children}</main>,
}));
vi.mock("@/components/sessions/task-selector", () => ({ TaskSelector: () => null }));
// jsdom cannot open a Radix Select; its items are all this needs.
vi.mock("@/components/ui/select", () => ({
  Select: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: ({ children }: { children: ReactNode }) => <ul>{children}</ul>,
  SelectItem: ({ children }: { children: ReactNode }) => <li>{children}</li>,
}));
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ user: { id: "u1", email: "eva@example.test" } }) }));
vi.mock("@/hooks/use-orgs", () => ({ useMyOrgs: () => ({ data: h.orgs }) }));
vi.mock("@/hooks/use-participants", () => ({
  useParticipants: () => ({ data: [{ id: "p1", name: "Sam Invented" }], isFetching: false }),
}));
vi.mock("@/hooks/use-sessions", () => ({
  useCreateSession: () => ({ isPending: false, mutateAsync: h.create }),
}));
vi.mock("@/hooks/use-invitations", () => ({
  useCreateInvitation: () => ({ isPending: false, mutateAsync: h.invite }),
}));
vi.mock("@/hooks/use-templates", () => ({
  useTemplates: () => ({ data: h.templates }),
  useTemplate: (id?: string) => ({ data: h.templates.find((t) => t.id === id) }),
}));

import { Route } from "@/routes/sessions/new";

const NewSession = (Route as unknown as { options: { component: ComponentType } }).options.component;

const template = (id: string, name: string, over: object) => ({
  id,
  name,
  user_id: "someone",
  org_id: null,
  is_public: false,
  template_tasks: [{ id: "k1" }],
  ...over,
});
const OWN = template("own", "My ticket app", { user_id: "u1" });
const PUBLIC = template("public", "Public library app", { is_public: true });
const CLASS = template("class", "Class thermostat app", { org_id: "o1" });
const TOOK_PART = template("took-part", "Bike sharing app", {});
const OTHER_CLASS = template("other-class", "Parking app", { org_id: "o2" });

const WHY =
  "You cannot run this template. It can be run by its owner, the members of its organization and the students working on it, or by anybody when it is public.";
const listed = () => screen.queryAllByRole("listitem").map((li) => li.textContent);
const start = () => screen.getByRole("button", { name: /Start Live Session/ }) as HTMLButtonElement;

beforeEach(() => {
  h.search = {};
  h.templates = [OWN, PUBLIC, CLASS, TOOK_PART, OTHER_CLASS];
  h.orgs = [{ id: "o1", organization_members: [{ user_id: "u1", role: "member" }] }];
  h.create.mockReset();
  h.invite.mockReset();
  h.error.mockReset();
});
afterEach(cleanup);

describe("Templates offered for a new session", () => {
  it("leaves out those that are visible but cannot be run", () => {
    render(<NewSession />);
    expect(listed()).toEqual(expect.arrayContaining([OWN.name, PUBLIC.name, CLASS.name]));
    expect(listed()).not.toContain(TOOK_PART.name);
  });

  // An assignment or a group gives access with or without a membership row,
  // and this page reads neither.
  it("keeps any organization's project, which the person may be assigned to", () => {
    h.orgs = [];
    render(<NewSession />);
    expect(listed()).toContain(CLASS.name);
    expect(listed()).toContain(OTHER_CLASS.name);
    expect(listed()).not.toContain(TOOK_PART.name);
  });

  it("says why when a link names one that cannot be run", () => {
    h.search = { templateId: "took-part", participantId: "p1" };
    render(<NewSession />);
    expect(screen.getByText(WHY)).toBeTruthy();
    expect(start().disabled).toBe(true);
    expect(listed()).toContain(TOOK_PART.name);
  });

  it("says why when the database refuses the session", async () => {
    h.search = { templateId: "class", participantId: "p1" };
    h.create.mockRejectedValue({ code: "42501", message: "new row violates row-level security policy" });
    render(<NewSession />);
    fireEvent.click(start());
    await vi.waitFor(() => expect(h.error).toHaveBeenCalledWith(WHY));
  });

  // A link is also refused to a student whose protocol waits for approval.
  it.each(["Generate Personal Link", "Generate Shared Link"])(
    "gives both reasons when the database refuses: %s",
    async (name) => {
      h.search = { templateId: "class" };
      h.invite.mockRejectedValue({ code: "42501" });
      render(<NewSession />);
      fireEvent.mouseDown(screen.getByRole("tab", { name: name.includes("Personal") ? "Personal Link" : "Shared Link" }));
      fireEvent.click(screen.getByRole("button", { name }));
      await vi.waitFor(() =>
        expect(h.error).toHaveBeenCalledWith(
          "The database refused this link. Either you cannot run this template, or it needs your instructor's approval first.",
        ),
      );
    },
  );

  it("keeps the general message for any other failure", async () => {
    h.search = { templateId: "class", participantId: "p1" };
    h.create.mockRejectedValue(new Error("offline"));
    render(<NewSession />);
    fireEvent.click(start());
    await vi.waitFor(() => expect(h.error).toHaveBeenCalledWith("Failed to create session"));
  });
});
