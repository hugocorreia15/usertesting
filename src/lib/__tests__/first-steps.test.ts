import { describe, expect, it } from "vitest";
import {
  planFirstSteps,
  readyTemplate,
  studentProject,
  type FirstStepsInput,
  type StepInvitation,
  type StepMembership,
  type StepSession,
  type StepTemplate,
} from "../first-steps";

const userId = "u1";

const tpl = (over: Partial<StepTemplate> = {}): StepTemplate => ({
  id: "t1",
  name: "Recipe search",
  user_id: userId,
  org_id: null,
  review_mode: "off",
  review_status: "draft",
  created_at: "2026-12-01T10:00:00Z",
  tasks: 3,
  ...over,
});

const ses = (over: Partial<StepSession> = {}): StepSession => ({
  id: "s1",
  template_id: "ready",
  user_id: userId,
  status: "planned",
  created_at: "2026-12-02T10:00:00Z",
  participantName: "P01",
  templateName: "Recipe search",
  is_pilot: false,
  ...over,
});

const inv = (over: Partial<StepInvitation> = {}): StepInvitation => ({
  id: "i1",
  template_id: "ready",
  created_at: "2026-12-02T10:00:00Z",
  templateName: "Recipe search",
  ...over,
});

const member = (
  orgId: string,
  role: StepMembership["role"],
  orgName = "Interaction Design 2027",
): StepMembership => ({ orgId, orgName, role });

const input = (over: Partial<FirstStepsInput>): FirstStepsInput => ({
  userId,
  templates: [],
  sessions: [],
  invitations: [],
  memberships: [],
  ...over,
});

const ready = tpl({ id: "ready", tasks: 3 });

describe("planFirstSteps", () => {
  it("starts a new account at the protocol, with every later step upcoming", () => {
    const plan = planFirstSteps(input({}))!;
    expect(plan.audience).toBe("evaluator");
    expect(plan.steps.map((s) => [s.id, s.state])).toEqual([
      ["protocol", "current"], ["session", "upcoming"], ["run", "upcoming"], ["results", "upcoming"]]);
  });

  it("keeps the protocol current for a template without tasks, and names it", () => {
    const s = planFirstSteps(input({ templates: [tpl({ id: "t1", tasks: 0 })] }))!.steps[0];
    expect([s.state, s.variant, s.template?.id]).toEqual(["current", "no-tasks", "t1"]);
  });

  it("completes the protocol with a task, naming the newest such template", () => {
    const templates = [
      tpl({ id: "t1", created_at: "2026-12-01T10:00:00Z", tasks: 2 }),
      tpl({ id: "t2", created_at: "2026-12-03T10:00:00Z", tasks: 4 }),
    ];
    expect(planFirstSteps(input({ templates }))!.steps[0]).toMatchObject({ state: "done", template: { id: "t2" } });
  });

  it("does not count another account's public template", () => {
    const templates = [tpl({ id: "public", user_id: "u2", org_id: null, tasks: 5 })];
    expect(planFirstSteps(input({ templates }))!.steps[0]).toMatchObject({ state: "current", template: undefined });
  });

  it("counts an organization template for a member of that organization", () => {
    const templates = [tpl({ id: "org-tpl", user_id: "u2", org_id: "o1", tasks: 2 })];
    const memberships = [member("o1", "member")];
    expect(planFirstSteps(input({ templates, memberships }))!.steps[0].state).toBe("done");
  });

  it("completes the session step with a link nobody has opened, and waits at run", () => {
    const steps = planFirstSteps(input({ templates: [ready], invitations: [inv()] }))!.steps;
    expect(steps[1]).toMatchObject({ state: "done", variant: "link-only" });
    expect(steps[2]).toMatchObject({ state: "current", variant: "link-only" });
  });

  it("points run at the newest planned session of one's own", () => {
    const sessions = [
      ses({ id: "s2", created_at: "2026-12-04T10:00:00Z" }),
      ses({ id: "s1", created_at: "2026-12-02T10:00:00Z" }),
      ses({ id: "colleague", user_id: "u2", created_at: "2026-12-05T10:00:00Z" }),
    ];
    expect(planFirstSteps(input({ templates: [ready], sessions }))!.steps[2])
      .toMatchObject({ state: "current", session: { id: "s2" } });
  });

  it("makes results current once a session of one's own has started", () => {
    const sessions = [ses({ id: "s1", status: "in_progress" })];
    expect(planFirstSteps(input({ templates: [ready], sessions }))!.steps.map((s) => s.state))
      .toEqual(["done", "done", "done", "current"]);
  });

  it("ends when a session of one's own is completed", () => {
    expect(planFirstSteps(input({ templates: [ready], sessions: [ses({ status: "completed" })] }))).toBeNull();
  });

  it("does not end on a colleague's completed session", () => {
    expect(planFirstSteps(input({ templates: [ready], sessions: [ses({ user_id: "u2", status: "completed" })] }))).not.toBeNull();
  });

  it("lets a student without a project wait for one", () => {
    const plan = planFirstSteps(input({ memberships: [member("o1", "student", "Interaction Design 2027")] }))!;
    expect([plan.audience, plan.orgName, plan.steps[0].id, plan.steps[0].variant])
      .toEqual(["student", "Interaction Design 2027", "project", "waiting"]);
  });

  it("completes a student's project step once the project has a task", () => {
    const templates = [tpl({ id: "p1", user_id: "teacher", org_id: "o1", tasks: 2 })];
    const memberships = [member("o1", "student")];
    expect(planFirstSteps(input({ templates, memberships }))!.steps[0])
      .toMatchObject({ id: "project", state: "done", template: { id: "p1" } });
  });

  it("adds an approval step for a project that requires review, current until approved", () => {
    const project = tpl({ id: "p1", user_id: "teacher", org_id: "o1", tasks: 2, review_mode: "required" });
    const memberships = [member("o1", "student")];
    const steps = planFirstSteps(input({
      templates: [{ ...project, review_status: "submitted" }], memberships }))!.steps;
    expect(steps.map((s) => s.id)).toEqual(["project", "review", "session", "run", "results"]);
    expect(steps[1]).toMatchObject({ state: "current", variant: "submitted", thing: "organizations" });
    const approved = planFirstSteps(input({
      templates: [{ ...project, review_status: "approved" }], memberships }))!.steps;
    expect(approved[1].state).toBe("done");
  });

  it("adds no approval step for advisory review", () => {
    const templates = [tpl({
      id: "p1", user_id: "teacher", org_id: "o1", tasks: 2, review_mode: "advisory", review_status: "submitted" })];
    const steps = planFirstSteps(input({ templates, memberships: [member("o1", "student")] }))!.steps;
    expect(steps.map((s) => s.id)).not.toContain("review");
  });

  it("points a student with two projects at the newest one with tasks", () => {
    const templates = [
      tpl({ id: "p-with-tasks", user_id: "teacher", org_id: "o1", tasks: 3, created_at: "2026-12-01T10:00:00Z" }),
      tpl({ id: "p-newer-empty", user_id: "teacher", org_id: "o1", tasks: 0, created_at: "2026-12-05T10:00:00Z" }),
    ];
    expect(planFirstSteps(input({ templates, memberships: [member("o1", "student")] }))!.steps[0].template?.id)
      .toBe("p-with-tasks");
  });

  it("reads the ready template from the plan", () => {
    expect(readyTemplate(planFirstSteps(input({ templates: [ready] })))?.id).toBe(ready.id);
    expect(readyTemplate(planFirstSteps(input({}))!)).toBeNull();
    expect(readyTemplate(undefined)).toBeNull();
  });

  // Added for rulings R14 and R15 and Review Focus 1 (preflight.md part D).

  it("carries the newest link on a link-only session step, so its template can be named", () => {
    const invitations = [
      inv({ id: "i-old", templateName: "Recipe search", created_at: "2026-12-02T10:00:00Z" }),
      inv({ id: "i-new", templateName: "Meal planner", created_at: "2026-12-06T10:00:00Z" }),
    ];
    const steps = planFirstSteps(input({ templates: [ready], invitations }))!.steps;
    expect(steps[1]).toMatchObject({ variant: "link-only", invitation: { id: "i-new", templateName: "Meal planner" } });
  });

  it("names the class of the project for a student in two classes", () => {
    const templates = [tpl({ id: "p2", user_id: "teacher", org_id: "o2", tasks: 2 })];
    const memberships = [
      member("o1", "student", "Interaction Design 2027"),
      member("o2", "student", "Usability Methods 2027"),
    ];
    const plan = planFirstSteps(input({ templates, memberships }))!;
    expect([plan.orgName, plan.steps[0].template?.id]).toEqual(["Usability Methods 2027", "p2"]);
  });

  it("names the first student class, in the order given, when there is no project", () => {
    const memberships = [
      member("o0", "owner", "Research Lab"),
      member("o2", "student", "Usability Methods 2027"),
      member("o1", "student", "Interaction Design 2027"),
    ];
    expect(planFirstSteps(input({ memberships }))!.orgName).toBe("Usability Methods 2027");
  });

  it("does not let a colleague's started session complete or name a step", () => {
    const sessions = [ses({ id: "colleague", user_id: "u2", status: "in_progress" })];
    const steps = planFirstSteps(input({ templates: [ready], sessions }))!.steps;
    expect(steps.map((s) => s.state)).toEqual(["done", "current", "upcoming", "upcoming"]);
    expect(steps.map((s) => s.session)).toEqual([undefined, undefined, undefined, undefined]);
  });

  it("keeps the first step that is not done current, even after a later one is done", () => {
    const sessions = [ses({ id: "s1", template_id: "public", status: "planned" })];
    const templates = [tpl({ id: "public", user_id: "u2", tasks: 4 })];
    expect(planFirstSteps(input({ templates, sessions }))!.steps.map((s) => s.state))
      .toEqual(["current", "done", "upcoming", "upcoming"]);
  });

  // Added in the follow-up round: pilots are left out, and which session each step names.

  it("leaves a pilot out, so a student waiting for approval keeps the steps", () => {
    const templates = [tpl({
      id: "p1", user_id: "teacher", org_id: "o1", tasks: 2, review_mode: "required", review_status: "submitted" })];
    const sessions = [ses({ id: "pilot", template_id: "p1", status: "completed", is_pilot: true })];
    const plan = planFirstSteps(input({ templates, sessions, memberships: [member("o1", "student")] }));
    expect(plan).not.toBeNull();
    expect(plan!.steps.map((s) => [s.id, s.state])).toEqual([
      ["project", "done"], ["review", "current"], ["session", "upcoming"], ["run", "upcoming"], ["results", "upcoming"]]);
    expect(plan!.steps.map((s) => s.session)).toEqual([undefined, undefined, undefined, undefined, undefined]);
  });

  it("names the started session at run and results, even when a planned one is newer", () => {
    const sessions = [
      ses({ id: "planned-new", status: "planned", created_at: "2026-12-05T10:00:00Z" }),
      ses({ id: "started-old", status: "in_progress", created_at: "2026-12-02T10:00:00Z" }),
    ];
    const steps = planFirstSteps(input({ templates: [ready], sessions, invitations: [inv()] }))!.steps;
    expect(steps[1].variant).toBeUndefined();
    expect(steps[1].invitation).toBeUndefined();
    expect(steps[2].session?.id).toBe("started-old");
    expect(steps[3].session?.id).toBe("started-old");
  });
});

describe("studentProject", () => {
  const memberships = [member("o1", "student")];
  const project = (tasks: number) => tpl({ id: "p1", user_id: "teacher", org_id: "o1", tasks });

  it("is undefined for an evaluator, and while there is no plan", () => {
    expect(studentProject(planFirstSteps(input({ templates: [ready] })))).toBeUndefined();
    expect(studentProject(undefined)).toBeUndefined();
    expect(studentProject(null)).toBeUndefined();
  });

  it("has no project for a student still waiting, even with a template of their own", () => {
    expect(studentProject(planFirstSteps(input({ memberships, templates: [ready] })))).toEqual({ project: null });
  });

  it("names the project, with tasks or without", () => {
    for (const tasks of [0, 3]) {
      const plan = planFirstSteps(input({ memberships, templates: [project(tasks)] }));
      expect(studentProject(plan)?.project?.id).toBe("p1");
    }
  });
});
