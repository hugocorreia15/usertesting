import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import {
  planFirstSteps,
  type FirstStepsInput,
  type FirstStepsPlan,
  type StepInvitation,
  type StepMembership,
  type StepSession,
  type StepTemplate,
} from "@/lib/first-steps";
import { EXAMPLE_NAME } from "@/lib/example-protocol";

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    to,
    hash,
    search,
    params,
    children,
  }: {
    to: string;
    hash?: string;
    search?: unknown;
    params?: unknown;
    children: React.ReactNode;
  }) => (
    <a
      href={to}
      data-to={to}
      data-hash={hash}
      data-search={JSON.stringify(search)}
      data-params={JSON.stringify(params)}
    >
      {children}
    </a>
  ),
  useNavigate: () => vi.fn(),
}));

// The real button needs a QueryClient and a router (R10).
vi.mock("@/components/templates/copy-example-button", () => ({
  CopyExampleButton: () => <button type="button">Copy the example</button>,
}));

import { FirstStepsCard } from "../first-steps-card";

afterEach(cleanup);

const userId = "u1";

const tpl = (over: Partial<StepTemplate> = {}): StepTemplate => ({
  id: "t1",
  name: EXAMPLE_NAME,
  user_id: userId,
  org_id: null,
  review_mode: "off",
  review_status: "draft",
  created_at: "2026-12-01T10:00:00Z",
  tasks: 5,
  ...over,
});

const ses = (over: Partial<StepSession> = {}): StepSession => ({
  id: "s1",
  template_id: "t1",
  user_id: userId,
  status: "planned",
  created_at: "2026-12-02T10:00:00Z",
  participantName: "P01",
  templateName: EXAMPLE_NAME,
  is_pilot: false,
  ...over,
});

const inv = (over: Partial<StepInvitation> = {}): StepInvitation => ({
  id: "i1",
  template_id: "t1",
  created_at: "2026-12-02T10:00:00Z",
  templateName: EXAMPLE_NAME,
  ...over,
});

const student: StepMembership[] = [{ orgId: "o1", orgName: "Interaction Design 2027", role: "student" }];
const project = tpl({ id: "p1", name: "Museum guide", user_id: "teacher", org_id: "o1", review_mode: "required" });

const plan = (over: Partial<FirstStepsInput> = {}): FirstStepsPlan =>
  planFirstSteps({ userId, templates: [], sessions: [], invitations: [], memberships: [], ...over })!;

const fresh = plan();
const noTasks = plan({ templates: [tpl({ name: "Bike rental", tasks: 0 })] });
const afterExample = plan({ templates: [tpl()] });
const oneTask = plan({ templates: [tpl({ name: "Library catalogue", tasks: 1 })] });
const linkOnly = plan({ templates: [tpl()], invitations: [inv()] });
const planned = plan({ templates: [tpl()], sessions: [ses()] });
const started = plan({ templates: [tpl()], sessions: [ses({ status: "in_progress" })] });
const studentWaiting = plan({ memberships: student });
const studentDraft = plan({ templates: [{ ...project, review_status: "draft" }], memberships: student });
const studentSubmitted = plan({ templates: [{ ...project, review_status: "submitted" }], memberships: student });
const studentChanges = plan({
  templates: [{ ...project, review_status: "changes_requested" }],
  memberships: student,
});

describe("FirstStepsCard", () => {
  it("opens the current step only, with its action", () => {
    render(<FirstStepsCard plan={afterExample} onHide={vi.fn()} />);
    expect(screen.getByRole("link", { name: "New session" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Start live session" })).toBeNull();
  });

  it("marks the current step for assistive technology", () => {
    render(<FirstStepsCard plan={afterExample} onHide={vi.fn()} />);
    expect(document.querySelector('[aria-current="step"]')!.textContent).toContain("Set up a session");
  });

  // With list-style none, Safari's VoiceOver drops a list that has no explicit role.
  it("keeps the steps a list for assistive technology", () => {
    render(<FirstStepsCard plan={afterExample} onHide={vi.fn()} />);
    expect(screen.getByRole("list").getAttribute("role")).toBe("list");
  });

  it("says in words which steps are done", () => {
    render(<FirstStepsCard plan={afterExample} onHide={vi.fn()} />);
    const done = screen.getAllByRole("listitem")[0].textContent!;
    expect(done).toContain("Done");
    expect(done).toContain(`"Example: a recipe app", 5 tasks`);
  });

  it("writes one task, not one tasks", () => {
    render(<FirstStepsCard plan={oneTask} onHide={vi.fn()} />);
    const done = screen.getAllByRole("listitem")[0].textContent!;
    expect(done).toContain(", 1 task");
    expect(done).not.toContain("1 tasks");
  });

  it("gives a student waiting for a project nothing to press but help", () => {
    render(<FirstStepsCard plan={studentWaiting} onHide={vi.fn()} />);
    expect(screen.getAllByRole("link").map((a) => a.textContent)).toEqual(["Help: Organizations & Classrooms"]);
  });

  it("hides when asked", () => {
    const onHide = vi.fn();
    render(<FirstStepsCard plan={afterExample} onHide={onHide} />);
    fireEvent.click(screen.getByRole("button", { name: "Hide these steps" }));
    expect(onHide).toHaveBeenCalledTimes(1);
  });

  it("contains no em dash in any step's copy", () => {
    for (const p of [
      fresh,
      noTasks,
      afterExample,
      linkOnly,
      planned,
      started,
      studentWaiting,
      studentDraft,
      studentSubmitted,
      studentChanges,
    ]) {
      const { container, unmount } = render(<FirstStepsCard plan={p} onHide={vi.fn()} />);
      expect(container.textContent).not.toContain("—");
      unmount();
    }
  });

  // R14: the link-only session step names the link's own template.
  it("names the template a link is for, and says a study when the name is unknown", () => {
    render(<FirstStepsCard plan={linkOnly} onHide={vi.fn()} />);
    expect(screen.getAllByRole("listitem")[1].textContent).toContain(`A link for "Example: a recipe app"`);
    cleanup();
    const nameless = plan({ templates: [tpl()], invitations: [inv({ templateName: null })] });
    render(<FirstStepsCard plan={nameless} onHide={vi.fn()} />);
    expect(screen.getAllByRole("listitem")[1].textContent).toContain("A link for a study");
  });

  it("starts the planned session the run step names", () => {
    render(<FirstStepsCard plan={planned} onHide={vi.fn()} />);
    const start = screen.getByRole("link", { name: "Start live session" });
    expect(start.getAttribute("data-to")).toBe("/sessions/$sessionId/live");
    expect(JSON.parse(start.getAttribute("data-params")!)).toEqual({ sessionId: "s1" });
  });

  it("counts five steps when a student's project needs approval", () => {
    render(<FirstStepsCard plan={studentDraft} onHide={vi.fn()} />);
    expect(screen.getByText("Five steps to the results of your first session.")).toBeTruthy();
    expect(screen.getAllByRole("listitem")).toHaveLength(5);
  });
});
