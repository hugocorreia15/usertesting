import { Link } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { CopyExampleButton } from "@/components/templates/copy-example-button";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";

/** The empty template lists. A student without a project is told one is coming. */
export function TemplatesEmpty({ studentWaiting }: { studentWaiting: boolean }) {
  return (
    <EmptyState
      variant="templates"
      title="No templates yet"
      description={[
        "A template is the protocol of a test: the tasks, the errors you will watch for, and the consent text.",
        ...(studentWaiting
          ? ["Your instructor has not given you a project yet; it appears here when they do."]
          : []),
        "Write one, or copy an invented example and change it.",
      ].join(" ")}
      help="templates"
      action={
        <>
          <Button asChild>
            <Link to="/templates/new">
              <Plus className="h-4 w-4" />
              New template
            </Link>
          </Button>
          <CopyExampleButton />
        </>
      }
    />
  );
}
