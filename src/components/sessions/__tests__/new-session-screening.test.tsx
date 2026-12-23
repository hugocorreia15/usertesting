import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentType, ReactNode } from "react";
import { ScreeningSaveError } from "@/lib/screening";

/** The Shared Link tab of New session: screening questions and a total. */
const h = vi.hoisted(() => ({
  invite: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  pending: false,
  paused: false,
  templates: [] as Record<string, unknown>[],
}));

vi.mock("sonner", () => ({ toast: { success: h.success, error: h.error } }));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: object) => ({ options, useSearch: () => ({ templateId: "own" }) }),
  Link: ({ children }: { children: ReactNode }) => <a href="#x">{children}</a>,
  useNavigate: () => () => {},
}));
vi.mock("@/components/layout/page-wrapper", () => ({
  PageWrapper: ({ children }: { children: ReactNode }) => <main>{children}</main>,
}));
vi.mock("@/components/sessions/task-selector", () => ({
  TaskSelector: ({
    selectedIds,
    onSelectedIdsChange,
    orderedTasks,
    onOrderChange,
  }: {
    selectedIds: string[];
    onSelectedIdsChange: (ids: string[]) => void;
    orderedTasks: { id: string }[];
    onOrderChange: (tasks: { id: string }[]) => void;
  }) => (
    <>
      <button onClick={() => onSelectedIdsChange(selectedIds.slice(1))}>
        {selectedIds.length} tasks selected
      </button>
      <button onClick={() => onOrderChange([...orderedTasks].reverse())}>Reverse the tasks</button>
    </>
  ),
}));
// jsdom can open neither a Radix Select nor, by a click, a Radix tab.
vi.mock("@/components/ui/select", () => ({
  Select: ({ children, onValueChange }: { children: ReactNode; onValueChange: (v: string) => void }) => (
    <div>
      <button onClick={() => onValueChange("other")}>Pick the other template</button>
      {children}
    </div>
  ),
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: () => null,
  SelectItem: () => null,
}));
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ user: { id: "u1", email: "eva@example.test" } }) }));
vi.mock("@/hooks/use-orgs", () => ({ useMyOrgs: () => ({ data: [] }) }));
vi.mock("@/hooks/use-participants", () => ({ useParticipants: () => ({ data: [], isFetching: false }) }));
vi.mock("@/hooks/use-sessions", () => ({ useCreateSession: () => ({ isPending: false }) }));
vi.mock("@/hooks/use-invitations", () => ({
  useCreateInvitation: () => ({ isPending: h.pending, isPaused: h.paused, mutateAsync: h.invite }),
}));
vi.mock("@/hooks/use-templates", () => ({
  useTemplates: () => ({ data: h.templates }),
  useTemplate: (id?: string) => ({ data: h.templates.find((t) => t.id === id) }),
}));

import { Route } from "@/routes/sessions/new";

const NewSession = (Route as unknown as { options: { component: ComponentType } }).options.component;

const template = (id: string) => ({
  id,
  name: id,
  user_id: "u1",
  org_id: null,
  template_tasks: [{ id: "k1" }, { id: "k2" }],
  template_participant_fields: [
    {
      id: `${id}-tf1`,
      template_id: id,
      label: "How often they take the bus",
      field_type: "select",
      options: ["Every day", "Hardly ever"],
      sort_order: 0,
    },
  ],
});

const openTab = (name: string) =>
  fireEvent.mouseDown(screen.getByRole("tab", { name }), { button: 0 });
function show() {
  const view = render(<NewSession />);
  openTab("Shared Link");
  return view;
}
const generate = () =>
  screen.getByRole("button", { name: /Generate Shared Link/ }) as HTMLButtonElement;
const total = () => screen.getByRole("spinbutton", { name: "Stop after" }) as HTMLInputElement;
const typeTotal = (value: string) => fireEvent.input(total(), { target: { value } });
const click = (name: string) => fireEvent.click(screen.getByRole("checkbox", { name }));
const press = () => act(async () => void fireEvent.click(generate()));

beforeEach(() => {
  h.templates = [template("own"), template("other")];
  h.invite.mockReset().mockResolvedValue({ code: "abc12345" });
  h.success.mockReset();
  h.error.mockReset();
  h.pending = false;
  h.paused = false;
});
afterEach(cleanup);

describe("New session, Shared Link", () => {
  it("makes a link with no questions and no total as before", async () => {
    show();
    expect(total().placeholder).toBe("No limit");
    expect(screen.getByText("The link stops accepting people once this many have joined.")).toBeTruthy();
    await press();
    expect(h.invite.mock.lastCall?.[0].max_responses).toBeUndefined();
    expect(h.invite.mock.lastCall?.[0].screening).toEqual([]);
    expect(screen.getByText("Shareable Link (unlimited participants)")).toBeTruthy();
  });

  it("is not ready while a question accepts nothing, and says why beside the button", () => {
    show();
    click("Ask before joining");
    expect(generate().disabled).toBe(true);
    const why = document.getElementById(generate().getAttribute("aria-describedby")!);
    expect(why?.textContent).toContain("Accept at least one answer");
    click("Accept Every day");
    expect(generate().disabled).toBe(false);
    expect(generate().getAttribute("aria-describedby")).toBeNull();
  });

  it("is not ready while the total is not a number of people", () => {
    show();
    typeTotal("0");
    expect(generate().disabled).toBe(true);
    expect(total().getAttribute("aria-invalid")).toBe("true");
    expect(screen.getAllByText("A limit must be a whole number of 1 or more.").length).toBe(2);
    typeTotal("12");
    expect(generate().disabled).toBe(false);
    expect(total().getAttribute("aria-invalid")).toBeNull();
  });

  it("says a reason once when a limit and the total share it", () => {
    show();
    click("Ask before joining");
    click("Accept Every day");
    fireEvent.input(screen.getByRole("spinbutton", { name: "Limit for Every day" }), {
      target: { value: "0" },
    });
    typeTotal("0");
    const why = document.getElementById(generate().getAttribute("aria-describedby")!);
    expect(why?.querySelectorAll("li")).toHaveLength(1);
  });

  it("sends the questions and the total, and says how many the link takes", async () => {
    show();
    click("Ask before joining");
    click("Accept Every day");
    typeTotal("12");
    await press();
    expect(h.invite.mock.lastCall?.[0]).toMatchObject({
      max_responses: 12,
      screening: [{ fieldId: "own-tf1", accepted: { "Every day": null } }],
    });
    expect(screen.getByText("Shareable Link (up to 12 people)")).toBeTruthy();
    // A change makes the link shown no longer the one that was asked for.
    typeTotal("13");
    expect(screen.queryByText(/Shareable Link/)).toBeNull();
  });

  it("starts again when the template changes", () => {
    show();
    click("Ask before joining");
    typeTotal("0");
    fireEvent.click(screen.getAllByRole("button", { name: "Pick the other template" })[0]);
    expect(total().value).toBe("");
    expect(
      screen.getByRole("checkbox", { name: "Ask before joining" }).getAttribute("aria-checked"),
    ).toBe("false");
    expect(generate().disabled).toBe(false);
  });

  it("refuses a total of one, next to the box and beside the button", () => {
    show();
    typeTotal("1");
    expect(generate().disabled).toBe(true);
    expect(total().getAttribute("aria-invalid")).toBe("true");
    expect(screen.getAllByText("For one person, use a personal link.")).toHaveLength(2);
    typeTotal("2");
    expect(generate().disabled).toBe(false);
  });

  it.each([
    ["made", () => Promise.resolve({ code: "abc12345" })],
    ["refused", () => Promise.reject(new Error("offline"))],
  ])("lets nothing be changed until the link is %s", async (_name, reply) => {
    let finish = () => {};
    h.invite.mockImplementation(
      () => new Promise((resolve, reject) => (finish = () => void reply().then(resolve, reject))),
    );
    show();
    click("Ask before joining");
    click("Accept Every day");
    const controls = () => [
      screen.getAllByRole("button", { name: "Pick the other template" })[0],
      screen.getByRole("button", { name: /tasks selected/ }),
      screen.getAllByRole("checkbox", { name: "Name" })[0],
      screen.getByRole("checkbox", { name: "Accept Every day" }),
      total(),
    ];
    await press();
    for (const control of controls()) expect(control.closest("[inert]")).not.toBeNull();
    await act(async () => finish());
    expect(document.querySelector("[inert]")).toBeNull();
  });

  it("keeps what was typed while another tab is open", () => {
    show();
    click("Ask before joining");
    click("Accept Every day");
    const box = () =>
      screen.getByRole("spinbutton", { name: "Limit for Every day" }) as HTMLInputElement;
    fireEvent.input(box(), { target: { value: "1.5" } });
    typeTotal("3000000000");
    openTab("Direct");
    openTab("Shared Link");
    expect(box().value).toBe("1.5");
    expect(total().value).toBe("3000000000");
  });

  it("keeps the tasks chosen when only the template's fields are read again", () => {
    const { rerender } = show();
    fireEvent.click(screen.getByRole("button", { name: "2 tasks selected" }));
    // As after a refused link: react-query keeps what did not change.
    h.templates = [{ ...h.templates[0], template_participant_fields: [] }, h.templates[1]];
    rerender(<NewSession />);
    expect(screen.getByRole("button", { name: "1 tasks selected" })).toBeTruthy();
  });

  const leaveOutTheFirst = () => fireEvent.click(screen.getByRole("button", { name: /tasks selected/ }));
  const reverse = () => fireEvent.click(screen.getByRole("button", { name: "Reverse the tasks" }));
  const sentTasks = async () => {
    await press();
    return h.invite.mock.lastCall?.[0].selected_task_ids;
  };

  it("ticks every task of another template", async () => {
    h.templates[1].template_tasks = [{ id: "o1" }, { id: "o2" }, { id: "o3" }];
    show();
    leaveOutTheFirst();
    reverse();
    fireEvent.click(screen.getAllByRole("button", { name: "Pick the other template" })[0]);
    expect(await sentTasks()).toEqual(["o1", "o2", "o3"]);
  });

  it("starts the tasks again, all and in the template's order, when a teammate adds one", async () => {
    const { rerender } = show();
    leaveOutTheFirst();
    reverse();
    h.templates = [
      { ...h.templates[0], template_tasks: [{ id: "k1" }, { id: "added" }, { id: "k2" }] },
      h.templates[1],
    ];
    rerender(<NewSession />);
    expect(await sentTasks()).toEqual(["k1", "added", "k2"]);
  });

  describe("while the link is being made", () => {
    const making = (paused: boolean) =>
      h.invite.mockImplementation(() => {
        h.pending = true;
        h.paused = paused;
        return new Promise(() => {});
      });

    it("says so on the button", async () => {
      making(false);
      show();
      await press();
      const button = screen.getByRole("button", { name: "Generating..." }) as HTMLButtonElement;
      expect(button.disabled).toBe(true);
      expect(screen.getByRole("status").textContent).toBe("");
    });

    it("says so on the button of a personal link", () => {
      const { rerender } = show();
      openTab("Personal Link");
      h.pending = h.paused = true;
      rerender(<NewSession />);
      expect(screen.getByRole("button", { name: "Generating..." })).toBeTruthy();
      expect(screen.getByRole("status").textContent).toBe("Waiting for the connection.");
    });

    it("says that it waits for the connection, where a screen reader hears it", async () => {
      making(true);
      show();
      const line = screen.getByRole("status");
      await press();
      expect(screen.getByRole("button", { name: "Generating..." })).toBeTruthy();
      expect(line.textContent).toBe("Waiting for the connection.");
      // Nothing inside an inert part of the page is announced.
      expect(line.closest("[inert]")).toBeNull();
      expect(document.querySelector("[inert]")).not.toBeNull();
    });
  });

  it("shows why the rules were not saved, and no link", async () => {
    h.invite.mockRejectedValue(new ScreeningSaveError("No link was created."));
    show();
    await press();
    expect(h.error).toHaveBeenCalledWith("No link was created.");
    expect(screen.queryByText(/Shareable Link/)).toBeNull();
  });
});
