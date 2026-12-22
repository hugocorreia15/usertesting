import { Link } from "@tanstack/react-router";

/** Under New session's participant picker while there is nobody to pick. */
export function NoParticipantsHint({
  templateId,
  linksAllowed = true,
}: {
  templateId?: string;
  /** False while the template waits for approval: no link to suggest then. */
  linksAllowed?: boolean;
}) {
  return (
    <p className="text-sm text-muted-foreground">
      {linksAllowed
        ? "No participants yet. Add one, or use a personal or shared link so they enter their own details."
        : "No participants yet."}{" "}
      <Link to="/participants/new" search={{ next: "session", templateId }} className="text-primary hover:underline">
        Add a participant
      </Link>
    </p>
  );
}
