/**
 * First steps: the way from an empty account to the results of its first
 * session, worked out from the rows the user already reads.
 *
 * Every step is done because something exists (a template with a task, a
 * session or a link, a started session), never because of a click. Only the
 * user's own sessions and invitations count, and only templates they may run
 * (their own, or one of an organization they belong to). A colleague's
 * session, a pilot session, or another account's public template never
 * completes a step.
 * Once a session of the user's own is completed the steps are over.
 */

import type { Thing } from "@/components/ui/shape-icon";
import type { ReviewMode, ReviewStatus } from "@/lib/review-gate";

export interface StepTemplate {
  id: string;
  name: string;
  user_id: string | null;
  org_id: string | null;
  review_mode: ReviewMode;
  review_status: ReviewStatus;
  created_at: string;
  tasks: number;
}

export interface StepSession {
  id: string;
  template_id: string;
  user_id: string | null;
  status: "planned" | "in_progress" | "completed";
  created_at: string;
  participantName: string;
  templateName: string | null;
  /** From `test_sessions.is_pilot`. The planner leaves pilots out entirely. */
  is_pilot: boolean;
}

export interface StepInvitation {
  id: string;
  template_id: string;
  created_at: string;
  /** The name of the template the link is for, for "A link for ..." (R14). */
  templateName: string | null;
}

export interface StepMembership {
  orgId: string;
  orgName: string;
  role: "owner" | "member" | "student";
}

export interface FirstStepsInput {
  userId: string;
  templates: readonly StepTemplate[];
  sessions: readonly StepSession[];
  /** The user's own invitations only. */
  invitations: readonly StepInvitation[];
  /** The user's own memberships only. */
  memberships: readonly StepMembership[];
}

export type StepId = "protocol" | "project" | "review" | "session" | "run" | "results";
export type StepState = "done" | "current" | "upcoming";
export type StepVariant = "no-tasks" | "waiting" | "link-only" | ReviewStatus;

export interface FirstStep {
  id: StepId;
  state: StepState;
  /** protocol, project: "templates"; review: "organizations"; session: "participants"; run: "sessions"; results: "analytics" */
  thing: Thing;
  /**
   * The template the step's link opens, or its summary names. Per step:
   * - protocol, project: the template the step opens, and the one its done summary names;
   * - review: the project whose approval the step waits for;
   * - session: the ready template that "New session" starts from. Its done summary
   *   names `session.templateName`, or `invitation.templateName` for a link, never this;
   * - run, results: unset; they name `session`.
   */
  template?: StepTemplate;
  session?: StepSession;
  /** The newest own link, on a link-only session step: its summary names the link's template. */
  invitation?: StepInvitation;
  variant?: StepVariant;
}

export interface FirstStepsPlan {
  audience: "evaluator" | "student";
  /** The student's organization, for the copy. Null for an evaluator. */
  orgName: string | null;
  steps: FirstStep[];
}

type Draft = Omit<FirstStep, "state"> & { done: boolean };

/** The latest by `created_at`; on a tie, the first one given. */
function newest<T extends { created_at: string }>(rows: readonly T[]): T | undefined {
  let best: T | undefined;
  let bestTime = -Infinity;
  for (const row of rows) {
    const time = Date.parse(row.created_at);
    if (best === undefined || time > bestTime) {
      best = row;
      bestTime = time;
    }
  }
  return best;
}

/** Null once the user has a completed session of their own: the steps are over. */
export function planFirstSteps(input: FirstStepsInput): FirstStepsPlan | null {
  const { userId, memberships } = input;

  // A colleague's session and a pilot count for nothing. A pilot is a rehearsal:
  // a student who runs one while waiting for approval keeps the steps.
  const ownSessions = input.sessions.filter((s) => s.user_id === userId && !s.is_pilot);
  if (ownSessions.some((s) => s.status === "completed")) return null;

  const studentOrgs = memberships.filter((m) => m.role === "student");
  const audience = studentOrgs.length > 0 ? "student" : "evaluator";
  const drafts: Draft[] = [];
  let orgName: string | null = null;
  let ready: StepTemplate | undefined;

  if (audience === "student") {
    // A project is a template of a class the user is a student in.
    const studentOrgIds = new Set(studentOrgs.map((m) => m.orgId));
    const projects = input.templates.filter((t) => t.org_id !== null && studentOrgIds.has(t.org_id));
    const withTasks = newest(projects.filter((t) => t.tasks > 0));
    const project = withTasks ?? newest(projects);
    ready = withTasks;
    orgName = (project && studentOrgs.find((m) => m.orgId === project.org_id)?.orgName) ?? studentOrgs[0].orgName;

    drafts.push(
      project
        ? { id: "project", thing: "templates", done: withTasks !== undefined, template: project }
        : { id: "project", thing: "templates", done: false, template: undefined, variant: "waiting" },
    );
    if (project?.review_mode === "required") {
      drafts.push({
        id: "review",
        thing: "organizations",
        done: project.review_status === "approved",
        template: project,
        variant: project.review_status,
      });
    }
  } else {
    // Runnable: one's own, or a template of an organization one belongs to.
    const memberOrgIds = new Set(memberships.map((m) => m.orgId));
    const runnable = input.templates.filter(
      (t) => t.user_id === userId || (t.org_id !== null && memberOrgIds.has(t.org_id)),
    );
    const withTasks = newest(runnable.filter((t) => t.tasks > 0));
    ready = withTasks;
    const fallback = withTasks ? undefined : newest(runnable);
    drafts.push(
      withTasks
        ? { id: "protocol", thing: "templates", done: true, template: withTasks }
        : fallback
          ? { id: "protocol", thing: "templates", done: false, template: fallback, variant: "no-tasks" }
          : { id: "protocol", thing: "templates", done: false, template: undefined },
    );
  }

  const latestSession = newest(ownSessions);
  const latestInvitation = newest(input.invitations);
  const linkOnly = latestSession === undefined && latestInvitation !== undefined;
  drafts.push({
    id: "session",
    thing: "participants",
    done: latestSession !== undefined || latestInvitation !== undefined,
    template: ready,
    session: latestSession,
    ...(linkOnly ? { invitation: latestInvitation, variant: "link-only" as const } : {}),
  });

  const started = newest(ownSessions.filter((s) => s.status !== "planned"));
  const planned = newest(ownSessions.filter((s) => s.status === "planned"));
  drafts.push({
    id: "run",
    thing: "sessions",
    done: started !== undefined,
    session: started ?? planned,
    ...(started === undefined && planned === undefined && latestInvitation !== undefined
      ? { variant: "link-only" as const }
      : {}),
  });

  drafts.push({
    id: "results",
    thing: "analytics",
    // Done only when a session of one's own is completed, and then there is no plan.
    done: false,
    session: newest(ownSessions.filter((s) => s.status === "in_progress")),
  });

  let currentGiven = false;
  const steps = drafts.map(({ done, ...step }): FirstStep => {
    if (done) return { ...step, state: "done" };
    if (currentGiven) return { ...step, state: "upcoming" };
    currentGiven = true;
    return { ...step, state: "current" };
  });

  return { audience, orgName, steps };
}

/** The template a session can be created from: the done protocol or project step's template. */
export function readyTemplate(plan: FirstStepsPlan | null | undefined): StepTemplate | null {
  const first = plan?.steps[0];
  if (!first || (first.id !== "protocol" && first.id !== "project") || first.state !== "done") return null;
  return first.template ?? null;
}

/**
 * Undefined unless the plan is a student's. Their project, with tasks or
 * without, is the project step's template; null while none has been given.
 */
export function studentProject(
  plan: FirstStepsPlan | null | undefined,
): { project: StepTemplate | null } | undefined {
  if (plan?.audience !== "student") return undefined;
  return { project: plan.steps[0].template ?? null };
}

export const hiddenKey = (userId: string) => `avalux-first-steps-hidden-${userId}`;
