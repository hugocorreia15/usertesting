import { Link } from "@tanstack/react-router";
import { helpTitle, type HelpAnchor } from "@/lib/help-anchors";

/** A text link to a help section, naming it, for places with room for words. */
export function HelpLink({ section }: { section: HelpAnchor }) {
  return (
    <Link to="/help" hash={section} className="text-sm text-primary hover:underline">
      Help: {helpTitle(section)}
    </Link>
  );
}
