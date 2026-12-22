import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { HelpLink } from "@/components/help/help-link";
import { CopyExampleButton } from "@/components/templates/copy-example-button";
import { Button } from "@/components/ui/button";
import { ShapeIcon } from "@/components/ui/shape-icon";
import type { FirstStep, FirstStepsPlan, StepTemplate } from "@/lib/first-steps";
import type { HelpAnchor } from "@/lib/help-anchors";
import { quoteName } from "@/lib/quote-names";
import { cn } from "@/lib/utils";

interface StepCopy {
  title: string;
  /** Shown only while the step is current, as are the actions and the help link. */
  body?: ReactNode;
  /** Shown after "Done" once the step is done. */
  summary?: string;
  actions?: ReactNode;
  help: HelpAnchor;
}

const COUNT = ["None", "One", "Two", "Three", "Four", "Five", "Six"];

const taskCount = (n: number) => (n === 1 ? "1 task" : `${n} tasks`);

/** "Name", n tasks: the template a protocol or project step is done with. */
const templateSummary = (t: StepTemplate | undefined) => t && `${quoteName(t.name)}, ${taskCount(t.tasks)}`;

function OpenTemplate({ template, edit, children }: { template: StepTemplate; edit?: boolean; children: ReactNode }) {
  return (
    <Button asChild>
      <Link
        to="/templates/$templateId"
        params={{ templateId: template.id }}
        search={edit ? { tab: "edit" } : {}}
      >
        {children}
      </Link>
    </Button>
  );
}

/** The words, actions and help section of one step, from the Design's copy table. */
function stepCopy(step: FirstStep, plan: FirstStepsPlan): StepCopy {
  const org = plan.orgName ? quoteName(plan.orgName) : null;

  switch (step.id) {
    case "protocol":
      if (step.variant === "no-tasks" && step.template) {
        return {
          title: "Write a protocol",
          body: `${quoteName(step.template.name)} has no tasks yet. A session needs at least one.`,
          actions: (
            <>
              <OpenTemplate template={step.template} edit>
                Add tasks
              </OpenTemplate>
              <CopyExampleButton />
            </>
          ),
          help: "templates",
        };
      }
      return {
        title: "Write a protocol",
        body: "A template holds the protocol of a test: the tasks the participant tries, the errors you will watch for, and the consent text they agree to. Write your own, or copy an invented example and change it.",
        summary: templateSummary(step.template),
        actions: (
          <>
            <Button asChild>
              <Link to="/templates/new">New template</Link>
            </Button>
            <CopyExampleButton />
          </>
        ),
        help: "templates",
      };

    case "project":
      if (!step.template) {
        return {
          title: "Wait for your project",
          body: `You joined ${org ?? "a class"} as a student. Your instructor gives each team a project, and it appears here and in Templates when they do.`,
          help: "organizations",
        };
      }
      return {
        title: "Write your project's protocol",
        body: `${org ?? "Your class"} gave you ${quoteName(step.template.name)}. Add the tasks, the errors to watch for and the consent text. Your instructor sees what you write.`,
        summary: templateSummary(step.template),
        actions: (
          <OpenTemplate template={step.template} edit>
            Open the project
          </OpenTemplate>
        ),
        help: "organizations",
      };

    case "review": {
      const body =
        step.variant === "submitted"
          ? "Waiting for your instructor. You can rehearse in the meantime: a session run now is recorded as a pilot."
          : step.variant === "changes_requested"
            ? "Your instructor asked for changes. Their note is on the project's page."
            : `${org ?? "Your class"} approves protocols before anyone is recruited. Request a review on the project's page when the tasks are ready. Until it is approved, links cannot be sent and sessions you run are recorded as pilots.`;
      return {
        title: "Get the protocol approved",
        body,
        summary: "Approved",
        actions: step.template && <OpenTemplate template={step.template}>Open the project</OpenTemplate>,
        help: "review",
      };
    }

    case "session": {
      // Names the session's or the link's own template, never step.template (the
      // ready one New session starts from), which may be another.
      const { session, invitation } = step;
      const summary = session
        ? session.templateName
          ? `${session.participantName}, ${quoteName(session.templateName)}`
          : session.participantName
        : `A link for ${invitation?.templateName ? quoteName(invitation.templateName) : "a study"}`;
      return {
        title: "Set up a session",
        body: "A session is one participant going through one template. Run it on this device with the participant beside you, or send a link and they join from their own phone or computer.",
        summary,
        actions: (
          <Button asChild>
            <Link to="/sessions/new" search={step.template ? { templateId: step.template.id } : {}}>
              New session
            </Link>
          </Button>
        ),
        help: "sessions",
      };
    }

    case "run":
      if (step.variant === "link-only" || !step.session) {
        return {
          title: "Run it live",
          body: "Your link is ready. When someone opens it, their session appears in Sessions and you start it from there.",
          actions: (
            <Button asChild>
              <Link to="/sessions">Open sessions</Link>
            </Button>
          ),
          help: "live",
        };
      }
      return {
        title: "Run it live",
        body: "When the participant is ready, start the session. The timer, the action count and the error keys are on one screen, and the participant's device follows along.",
        summary: `${step.session.participantName}, started`,
        actions: (
          <Button asChild>
            <Link to="/sessions/$sessionId/live" params={{ sessionId: step.session.id }}>
              Start live session
            </Link>
          </Button>
        ),
        help: "live",
      };

    case "results":
      return {
        title: "Read the results",
        body: "Finish the open session. When its last task ends, its page opens with the results: how each task went, how long it took, and when errors and hesitations happened.",
        help: "analytics",
      };
  }
}

function StepRow({ step, plan, last }: { step: FirstStep; plan: FirstStepsPlan; last: boolean }) {
  const copy = stepCopy(step, plan);
  const current = step.state === "current";
  const upcoming = step.state === "upcoming";

  return (
    <li aria-current={current ? "step" : undefined} className="grid grid-cols-[28px_1fr] gap-x-3">
      <div className="flex flex-col items-center">
        <span className={cn("flex", upcoming && "opacity-35")}>
          <ShapeIcon thing={step.thing} className="size-7" />
        </span>
        {!last && <span aria-hidden="true" className="my-1 w-0.5 flex-1 rounded-full bg-border" />}
      </div>
      <div className={cn("min-w-0 break-words", !last && "pb-5")}>
        <div className="flex min-h-7 flex-wrap items-center gap-x-3">
          <h3 className={cn("font-semibold", upcoming && "font-medium text-muted-foreground")}>{copy.title}</h3>
          {step.state === "done" && (
            <p className="basis-full text-sm text-muted-foreground sm:ml-auto sm:basis-auto">
              <span className="font-medium text-foreground">Done</span>
              {copy.summary && ` ${copy.summary}`}
            </p>
          )}
        </div>
        {current && (
          <>
            {copy.body && <p className="mt-1 max-w-prose text-sm text-muted-foreground">{copy.body}</p>}
            {copy.actions && <div className="mt-3 flex flex-wrap gap-2.5">{copy.actions}</div>}
            <div className="mt-3">
              <HelpLink section={copy.help} />
            </div>
          </>
        )}
      </div>
    </li>
  );
}

/**
 * The way from an empty account to the results of its first session, on the
 * dashboard. Only the current step is open; a done step says so in words, and
 * an upcoming one is faint. The markers are the sidebar's shapes, so each step
 * looks like the part of the app it sends you to.
 */
export function FirstStepsCard({ plan, onHide }: { plan: FirstStepsPlan; onHide: () => void }) {
  return (
    <section
      id="first-steps"
      aria-labelledby="first-steps-title"
      className="animate-arrive rounded-xl border bg-card px-5 py-5 shadow-sm sm:px-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h2 id="first-steps-title" className="text-[17px] font-bold">
          First steps
        </h2>
        <Button type="button" variant="ghost" size="sm" className="-mr-2 text-primary" onClick={onHide}>
          Hide these steps
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">
        {COUNT[plan.steps.length] ?? plan.steps.length} steps to the results of your first session.
      </p>
      <ol role="list" className="mt-5">
        {plan.steps.map((step, i) => (
          <StepRow key={step.id} step={step} plan={plan} last={i === plan.steps.length - 1} />
        ))}
      </ol>
    </section>
  );
}
