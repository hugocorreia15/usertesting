import { Link } from "@tanstack/react-router";

/** Under New session's participant picker while there is nobody to pick. */
export function NoParticipantsHint({ templateId }: { templateId?: string }) {
  return (
    <p className="text-sm text-muted-foreground">
      No participants yet. Add one, or use a personal or shared link so they enter their own details.{" "}
      <Link to="/participants/new" search={{ next: "session", templateId }} className="text-primary hover:underline">
        Add a participant
      </Link>
    </p>
  );
}
