import { Link } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { CopyExampleButton } from "@/components/templates/copy-example-button";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";

/**
 * The empty session list: a new session from the ready template, or, while no
 * template is ready, the way to one.
 */
export function SessionsEmpty({ ready }: { ready: { id: string } | null }) {
  return (
    <EmptyState
      variant="sessions"
      title="No sessions yet"
      description={`A session is one participant going through one template. ${
        ready
          ? "Run it on this device, or send a link so they join from their own."
          : "Write a template first: it holds the tasks the session runs."
      }`}
      help="sessions"
      action={
        ready ? (
          <Button asChild>
            <Link to="/sessions/new" search={{ templateId: ready.id }}>
              <Plus className="h-4 w-4" />
              New session
            </Link>
          </Button>
        ) : (
          <>
            <Button asChild>
              <Link to="/templates/new">
                <Plus className="h-4 w-4" />
                New template
              </Link>
            </Button>
            <CopyExampleButton />
          </>
        )
      }
    />
  );
}
