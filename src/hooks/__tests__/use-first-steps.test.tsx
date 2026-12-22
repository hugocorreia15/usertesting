import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";

/**
 * The hook reads four queries and the signed-in user. Each is faked with a
 * value the test can change; the planner and `templateCounts` are the real ones,
 * so a row shaped like the list query's is counted as the app counts it (R23).
 */
const state = vi.hoisted(() => ({
  user: null as { id: string } | null,
  templates: {} as Record<string, unknown>,
  sessions: {} as Record<string, unknown>,
  invitations: {} as Record<string, unknown>,
  orgs: {} as Record<string, unknown>,
  /** What TanStack Query returns for a disabled query with nothing cached. */
  disabled: { data: undefined, isPending: true, isLoading: false, isError: false },
}));

vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ user: state.user }) }));
vi.mock("@/hooks/use-templates", async (orig) => ({
  ...(await orig<typeof import("@/hooks/use-templates")>()),
  useTemplates: () => state.templates,
}));
vi.mock("@/hooks/use-sessions", () => ({ useSessions: () => state.sessions }));
// A disabled query is pending forever but never loading; the fakes say so too.
vi.mock("@/hooks/use-invitations", () => ({
  useMyInvitations: vi.fn((opts?: { enabled?: boolean }) =>
    opts?.enabled === false ? state.disabled : state.invitations,
  ),
}));
vi.mock("@/hooks/use-orgs", () => ({
  useMyOrgs: vi.fn((opts?: { enabled?: boolean }) =>
    opts?.enabled === false ? state.disabled : state.orgs,
  ),
}));

import { useFirstSteps } from "../use-first-steps";
import { useMyInvitations } from "@/hooks/use-invitations";
import { useMyOrgs } from "@/hooks/use-orgs";

// Invented rows, shaped as the list queries return them.
const template = (over: Record<string, unknown> = {}) => ({
  id: "tpl-recipe",
  name: "Example: a recipe app",
  user_id: "u1",
  org_id: null,
  review_mode: "off",
  review_status: "draft",
  created_at: "2026-12-01T10:00:00Z",
  template_tasks: [{ count: 0 }],
  test_sessions: [{ count: 0 }],
  inspections: [{ count: 0 }],
  ...over,
});
const session = (over: Record<string, unknown> = {}) => ({
  id: "s1",
  template_id: "tpl-recipe",
  user_id: "u1",
  status: "planned",
  is_pilot: false,
  created_at: "2026-12-02T10:00:00Z",
  templates: { name: "Example: a recipe app" },
  participants: { name: "Rita Fernandes" },
  ...over,
});
const completedOwn = session({ status: "completed" });
const invitation = (over: Record<string, unknown> = {}) => ({
  id: "inv1",
  template_id: "tpl-recipe",
  user_id: "u1",
  is_active: true,
  expires_at: null,
  max_responses: null,
  response_count: 0,
  created_at: "2026-12-03T10:00:00Z",
  templates: { name: "Example: a recipe app" },
  ...over,
});

const loaded = (data: unknown) => ({ data, isPending: false, isLoading: false, isError: false });

beforeEach(() => {
  vi.clearAllMocks();
  state.user = { id: "u1" };
  state.templates = loaded([]);
  state.sessions = loaded([]);
  state.invitations = loaded([]);
  state.orgs = loaded([]);
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
});

describe("useFirstSteps", () => {
  it("gives no plan while the sessions are still loading", () => {
    state.sessions = { data: undefined, isPending: true };
    expect(renderHook(useFirstSteps).result.current.plan).toBeUndefined();
  });

  it("hides for this account only", () => {
    const { result, rerender } = renderHook(useFirstSteps);
    act(() => result.current.hide());
    expect(result.current.hidden).toBe(true);
    expect(localStorage.getItem("avalux-first-steps-hidden-u1")).toBe("1");
    state.user = { id: "u2" };
    rerender();
    expect(result.current.hidden).toBe(false);
  });

  it("keeps working when storage refuses", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("full");
    });
    const { result } = renderHook(useFirstSteps);
    act(() => result.current.hide());
    expect(result.current.hidden).toBe(true);
  });

  it("falls back to the evaluator steps when the organizations cannot be read", () => {
    state.orgs = { data: undefined, isPending: false, isError: true };
    expect(renderHook(useFirstSteps).result.current.plan?.audience).toBe("evaluator");
  });

  it("does not read invitations or organizations once a session of one's own is completed", () => {
    state.sessions = loaded([completedOwn]);
    renderHook(useFirstSteps);
    expect(useMyInvitations).toHaveBeenLastCalledWith({ enabled: false });
    expect(useMyOrgs).toHaveBeenLastCalledWith({ enabled: false });
  });

  // Beyond the brief: the rulings made for this task and after Task 2.

  it("gives no plan while the templates load, and none at all once a session of one's own is completed", () => {
    state.templates = { data: undefined, isPending: true, isLoading: true };
    expect(renderHook(useFirstSteps).result.current.plan).toBeUndefined();
    cleanup();
    state.templates = loaded([]);
    state.sessions = loaded([completedOwn]);
    expect(renderHook(useFirstSteps).result.current.plan).toBeNull();
  });

  it("gives no plan while the organizations or the links are still loading (R12)", () => {
    state.orgs = { data: undefined, isPending: true, isLoading: true };
    expect(renderHook(useFirstSteps).result.current.plan).toBeUndefined();
    cleanup();
    state.orgs = loaded([]);
    state.invitations = { data: undefined, isPending: true, isLoading: true };
    expect(renderHook(useFirstSteps).result.current.plan).toBeUndefined();
  });

  it("counts tasks as the template list does, and a completed pilot does not end the steps", () => {
    state.templates = loaded([template({ template_tasks: [{ count: 2 }] })]);
    state.sessions = loaded([session({ status: "completed", is_pilot: true })]);
    const plan = renderHook(useFirstSteps).result.current.plan;
    expect(plan?.steps[0]).toMatchObject({ id: "protocol", state: "done", template: { id: "tpl-recipe", tasks: 2 } });
    expect(plan?.steps[1]).toMatchObject({ id: "session", state: "current" });
    expect(useMyInvitations).toHaveBeenLastCalledWith({ enabled: true });
    expect(useMyOrgs).toHaveBeenLastCalledWith({ enabled: true });
  });

  it("names the session's participant and template", () => {
    state.templates = loaded([template({ template_tasks: [{ count: 2 }] })]);
    state.sessions = loaded([session({ status: "in_progress" })]);
    const run = renderHook(useFirstSteps).result.current.plan?.steps.find((s) => s.id === "run");
    expect(run?.session).toMatchObject({
      id: "s1",
      participantName: "Rita Fernandes",
      templateName: "Example: a recipe app",
      is_pilot: false,
    });
  });

  const linkStep = (over: Record<string, unknown>) => {
    state.templates = loaded([template({ template_tasks: [{ count: 2 }] })]);
    state.invitations = loaded([invitation(over)]);
    return renderHook(useFirstSteps).result.current.plan?.steps[1];
  };

  it("does not count another account's link left in the cache", () => {
    expect(linkStep({ user_id: "u2" })).toMatchObject({ id: "session", state: "current" });
  });

  it("does not count a link whose responses are all used up", () => {
    expect(linkStep({ max_responses: 1, response_count: 1 })).toMatchObject({ id: "session", state: "current" });
  });

  it("counts a capped link that still has responses left", () => {
    expect(linkStep({ max_responses: 3, response_count: 1 })).toMatchObject({ id: "session", state: "done" });
  });

  it("counts only links that are still open, and names the link's template", () => {
    state.templates = loaded([template({ template_tasks: [{ count: 2 }] })]);
    state.invitations = loaded([
      invitation({ id: "off", is_active: false }),
      invitation({ id: "past", expires_at: "2020-01-01T00:00:00Z" }),
    ]);
    const closed = renderHook(useFirstSteps).result.current.plan?.steps[1];
    expect(closed).toMatchObject({ id: "session", state: "current" });
    cleanup();

    state.invitations = loaded([
      invitation({ id: "open", expires_at: "2999-01-01T00:00:00Z", templates: { name: "Example: a recipe app" } }),
    ]);
    const open = renderHook(useFirstSteps).result.current.plan?.steps[1];
    expect(open).toMatchObject({
      id: "session",
      state: "done",
      variant: "link-only",
      invitation: { id: "open", templateName: "Example: a recipe app" },
    });
    cleanup();

    // No end date at all: open for as long as it is switched on.
    state.invitations = loaded([invitation({ id: "no-end", expires_at: null })]);
    expect(renderHook(useFirstSteps).result.current.plan?.steps[1]).toMatchObject({
      id: "session",
      state: "done",
      invitation: { id: "no-end" },
    });
  });

  it("still plans when the links cannot be read", () => {
    state.templates = loaded([template({ template_tasks: [{ count: 2 }] })]);
    state.invitations = { data: undefined, isPending: false, isLoading: false, isError: true };
    const plan = renderHook(useFirstSteps).result.current.plan;
    expect(plan?.audience).toBe("evaluator");
    expect(plan?.steps[1]).toMatchObject({ id: "session", state: "current" });
  });

  it("names a participant the user may not read as hidden", () => {
    state.templates = loaded([template({ template_tasks: [{ count: 2 }] })]);
    state.sessions = loaded([session({ status: "in_progress", participants: null })]);
    const run = renderHook(useFirstSteps).result.current.plan?.steps.find((s) => s.id === "run");
    expect(run?.session?.participantName).toBe("Hidden participant");
  });

  it("takes the role from the user's own member row", () => {
    state.orgs = loaded([
      {
        id: "org-class",
        name: "Interaction Design 2027",
        organization_members: [
          { org_id: "org-class", user_id: "teacher", role: "owner" },
          { org_id: "org-class", user_id: "u1", role: "student" },
        ],
      },
      {
        id: "org-other",
        name: "Another class",
        organization_members: [{ org_id: "org-other", user_id: "someone", role: "student" }],
      },
    ]);
    const plan = renderHook(useFirstSteps).result.current.plan;
    expect(plan).toMatchObject({ audience: "student", orgName: "Interaction Design 2027" });
    expect(plan?.steps[0]).toMatchObject({ id: "project", variant: "waiting" });
  });

  it("keeps hide and show the same functions for the same account (R13)", () => {
    const { result, rerender } = renderHook(useFirstSteps);
    const { hide, show } = result.current;
    rerender();
    act(() => result.current.hide());
    expect(result.current.hide).toBe(hide);
    expect(result.current.show).toBe(show);
    act(() => result.current.show());
    expect(result.current.hidden).toBe(false);
    expect(localStorage.getItem("avalux-first-steps-hidden-u1")).toBeNull();
  });

  it("reads a choice already kept in this browser", () => {
    localStorage.setItem("avalux-first-steps-hidden-u1", "1");
    expect(renderHook(useFirstSteps).result.current.hidden).toBe(true);
  });

  it("follows an account that signs in after the first render, and keeps each account's own choice (R13)", () => {
    localStorage.setItem("avalux-first-steps-hidden-u1", "1");
    state.user = null;
    const { result, rerender } = renderHook(useFirstSteps);
    expect(result.current.hidden).toBe(false);

    state.user = { id: "u1" };
    rerender();
    expect(result.current.hidden).toBe(true);

    state.user = { id: "u2" };
    rerender();
    expect(result.current.hidden).toBe(false);
    act(() => result.current.hide());
    expect(result.current.hidden).toBe(true);
    expect(localStorage.getItem("avalux-first-steps-hidden-u2")).toBe("1");
    expect(localStorage.getItem("avalux-first-steps-hidden-u1")).toBe("1");

    act(() => result.current.show());
    expect(result.current.hidden).toBe(false);
    expect(localStorage.getItem("avalux-first-steps-hidden-u2")).toBeNull();
    expect(localStorage.getItem("avalux-first-steps-hidden-u1")).toBe("1");
  });

  it("shows the steps when storage cannot be read, and clears them when it cannot be written", () => {
    localStorage.setItem("avalux-first-steps-hidden-u1", "1");
    const getItem = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    const unreadable = renderHook(useFirstSteps);
    expect(unreadable.result.current.hidden).toBe(false);
    cleanup();
    getItem.mockRestore();

    const { result } = renderHook(useFirstSteps);
    expect(result.current.hidden).toBe(true);
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    act(() => result.current.show());
    expect(result.current.hidden).toBe(false);
  });

  it("does nothing for a signed-out visitor", () => {
    state.user = null;
    const { result } = renderHook(useFirstSteps);
    expect(useMyInvitations).toHaveBeenLastCalledWith({ enabled: false });
    expect(useMyOrgs).toHaveBeenLastCalledWith({ enabled: false });
    expect(result.current.plan).toBeUndefined();
    act(() => result.current.hide());
    expect(result.current.hidden).toBe(false);
    expect(localStorage.length).toBe(0);
  });
});

// Fix round 1: the dashboard keeps its sessions card loading, not empty, while
// the steps are still being worked out, and only then.
describe("useFirstSteps loading", () => {
  const reading = { data: undefined, isPending: true, isLoading: true, isError: false };

  it("is loading while an enabled link query loads, and not once it resolves", () => {
    state.invitations = reading;
    const { result, rerender } = renderHook(useFirstSteps);
    expect([result.current.loading, result.current.plan]).toEqual([true, undefined]);
    state.invitations = loaded([]);
    rerender();
    expect(result.current.loading).toBe(false);
    expect(result.current.plan).toBeTruthy();
  });

  it("is loading while the organizations, the templates or the sessions load", () => {
    state.orgs = reading;
    expect(renderHook(useFirstSteps).result.current.loading).toBe(true);
    cleanup();
    state.orgs = loaded([]);
    state.templates = reading;
    expect(renderHook(useFirstSteps).result.current.loading).toBe(true);
    cleanup();
    state.templates = loaded([]);
    state.sessions = reading;
    expect(renderHook(useFirstSteps).result.current.loading).toBe(true);
  });

  it("is not loading after a failed link read, nor after a failed sessions read", () => {
    state.invitations = { data: undefined, isPending: false, isLoading: false, isError: true };
    expect(renderHook(useFirstSteps).result.current.loading).toBe(false);
    cleanup();
    state.invitations = loaded([]);
    state.sessions = { data: undefined, isPending: false, isLoading: false, isError: true };
    const { result } = renderHook(useFirstSteps);
    expect([result.current.loading, result.current.plan]).toEqual([false, undefined]);
  });

  // A disabled query is pending for good: read as pending, the sessions card
  // of an account whose steps are over would never stop loading.
  it("is not loading once a session of one's own is completed and links are no longer read", () => {
    state.sessions = loaded([completedOwn]);
    const { result } = renderHook(useFirstSteps);
    expect(useMyInvitations).toHaveBeenLastCalledWith({ enabled: false });
    expect([result.current.loading, result.current.plan]).toEqual([false, null]);
  });

  it("is not loading for a signed-out visitor", () => {
    state.user = null;
    state.templates = reading;
    state.sessions = reading;
    expect(renderHook(useFirstSteps).result.current.loading).toBe(false);
  });
});
