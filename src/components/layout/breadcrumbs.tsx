import { cn } from "@/lib/utils";
import { Link, useLocation, useParams } from "@tanstack/react-router";
import { useSession } from "@/hooks/use-sessions";
import { useTemplate } from "@/hooks/use-templates";
import { useParticipant } from "@/hooks/use-participants";
import { useInspection } from "@/hooks/use-inspections";
import { ChevronRight, Home } from "lucide-react";
import { Fragment } from "react";

interface Crumb {
  label: string;
  href?: string;
}

function useBreadcrumbs(): Crumb[] {
  const location = useLocation();
  const params = useParams({ strict: false }) as Record<string, string>;
  const pathname = location.pathname;

  const { data: session } = useSession(params.sessionId);
  const { data: inspectionDetail } = useInspection(params.inspectionId);
  const inspection = inspectionDetail?.inspection;
  // An inspection page has no templateId in its URL; its study comes from the row.
  const { data: template } = useTemplate(params.templateId ?? inspection?.template_id);
  const { data: participant } = useParticipant(params.participantId);

  const crumbs: Crumb[] = [];

  // Sessions
  if (pathname.startsWith("/sessions")) {
    crumbs.push({ label: "Sessions", href: "/sessions" });

    if (params.sessionId) {
      // Template name as a link to the template
      if (session?.template_id) {
        crumbs.push({
          label: session.templates?.name ?? "...",
          href: `/templates/${session.template_id}`,
        });
      }

      const sessionLabel = session
        ? `${session.participants?.name ?? "Session"}`
        : "...";

      const subPage = {
        "/live": "Live Mode",
        "/edit": "Edit",
        "/corate": "Co-rate",
        "/observe": "Observe",
      }[pathname.slice(pathname.lastIndexOf("/"))];

      if (subPage) {
        crumbs.push({
          label: sessionLabel,
          href: `/sessions/${params.sessionId}`,
        });
        crumbs.push({ label: subPage });
      } else {
        crumbs.push({ label: sessionLabel });
      }
    } else if (pathname.endsWith("/new")) {
      crumbs.push({ label: "New Session" });
    }
  }

  // Templates
  else if (pathname.startsWith("/templates")) {
    crumbs.push({ label: "Templates", href: "/templates" });

    if (params.templateId) {
      crumbs.push({ label: template?.name ?? "..." });
    } else if (pathname.endsWith("/new")) {
      crumbs.push({ label: "New Template" });
    }
  }

  // Inspections belong to a study, so they sit under Templates.
  else if (pathname.startsWith("/inspections")) {
    crumbs.push({ label: "Templates", href: "/templates" });
    if (inspection) {
      crumbs.push({
        label: template?.name ?? "...",
        href: `/templates/${inspection.template_id}`,
      });
    }
    crumbs.push({ label: inspection?.subject_name ?? "..." });
  }

  // Participants
  else if (pathname.startsWith("/participants")) {
    crumbs.push({ label: "Participants", href: "/participants" });

    if (params.participantId) {
      crumbs.push({ label: participant?.name ?? "..." });
    } else if (pathname.endsWith("/new")) {
      crumbs.push({ label: "New Participant" });
    }
  }

  // Analytics
  else if (pathname.startsWith("/analytics")) {
    crumbs.push({ label: "Analytics" });
  }

  return crumbs;
}

export function Breadcrumbs() {
  const crumbs = useBreadcrumbs();

  if (crumbs.length === 0) return null;

  return (
    <nav aria-label="Breadcrumbs" className="flex items-center gap-1 text-sm text-muted-foreground">
      <Link
        to="/"
        aria-label="Dashboard"
        className="flex items-center hover:text-foreground transition-colors"
      >
        <Home className="h-3.5 w-3.5" />
      </Link>
      {crumbs.map((crumb, i) => {
        const isLast = i === crumbs.length - 1;
        // On a phone there is room for where one is and the step before it.
        const early = i < crumbs.length - 2 && "max-sm:hidden";

        return (
          <Fragment key={i}>
            <ChevronRight aria-hidden="true" className={cn("h-3 w-3 shrink-0", early)} />
            {crumb.href && !isLast ? (
              <Link
                to={crumb.href}
                // Only the last crumb is the current page, not every parent.
                activeOptions={{ exact: true }}
                className={cn("max-w-[180px] truncate transition-colors hover:text-foreground", early)}
              >
                {crumb.label}
              </Link>
            ) : (
              <span
                className={
                  isLast
                    ? "text-foreground font-medium truncate max-w-[200px]"
                    : "truncate max-w-[150px]"
                }
              >
                {crumb.label}
              </span>
            )}
          </Fragment>
        );
      })}
    </nav>
  );
}
