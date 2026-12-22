import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { CopyExampleButton } from "@/components/templates/copy-example-button";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import type { ReviewMode, ReviewStatus } from "@/lib/review-gate";

/**
 * The empty session list: a new session from the ready template, or, while no
 * template is ready, the way to one. A student's sessions run on their class
 * project, so they are sent to it and never to a template of their own. While
 * that project waits for approval they can rehearse, but not send a link.
 */
export function SessionsEmpty({
  ready,
  student,
}: {
  ready: { id: string; review_mode?: ReviewMode; review_status?: ReviewStatus } | null;
  student?: { project: { id: string } | null };
}) {
  let next: string;
  let action: ReactNode;
  if (ready) {
    const awaitingApproval =
      student !== undefined && ready.review_mode === "required" && ready.review_status !== "approved";
    next = awaitingApproval
      ? "Until your project is approved, links cannot be sent and sessions you run are recorded as pilots."
      : "Run it on this device, or send a link so they join from their own.";
    action = (
      <Button asChild>
        <Link to="/sessions/new" search={{ templateId: ready.id }}>
          <Plus className="h-4 w-4" />
          New session
        </Link>
      </Button>
    );
  } else if (student?.project) {
    next = "Add the tasks to your project first: they are what the session runs.";
    action = (
      <Button asChild>
        <Link to="/templates/$templateId" params={{ templateId: student.project.id }} search={{ tab: "edit" }}>
          Open the project
        </Link>
      </Button>
    );
  } else if (student) {
    next = "Your instructor has not given you a project yet; it appears in Templates when they do.";
  } else {
    next = "Write a template first: it holds the tasks the session runs.";
    action = (
      <>
        <Button asChild>
          <Link to="/templates/new">
            <Plus className="h-4 w-4" />
            New template
          </Link>
        </Button>
        <CopyExampleButton />
      </>
    );
  }

  return (
    <EmptyState
      variant="sessions"
      title="No sessions yet"
      description={`A session is one participant going through one template. ${next}`}
      help="sessions"
      action={action}
    />
  );
}
