import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { SessionTape } from "@/components/sessions/session-tape";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusBadge } from "@/components/ui/status-badge";
import { ranAt, shortDay } from "@/lib/session-date";
import type { SessionTape as Tape } from "@/lib/session-tape";
import { cn } from "@/lib/utils";

/** A session as the lists read it. */
export interface ListedSession {
  id: string;
  status: string;
  started_at: string | null;
  completed_at: string | null;
  created_at: string;
  evaluator_name: string | null;
  templates: { name: string } | null;
  participants: { name: string } | null;
}

/**
 * One session in a list: who, what, its tape, its state, the day it ran and
 * its SUS. The whole row opens it. On a phone the same parts wrap into two
 * lines, so no column is ever out of sight.
 */
export function SessionRow({
  session,
  tape,
  actions,
}: {
  session: ListedSession;
  tape: Tape | undefined;
  actions?: ReactNode;
}) {
  const ran = ranAt(session);
  return (
    <li className="relative flex min-h-[60px] flex-wrap items-center gap-x-5 gap-y-1.5 border-t px-4 py-2.5 transition-colors duration-150 first:border-t-0 hover:bg-card-hover sm:px-6">
      <div className="-order-2 min-w-0 flex-[1_1_calc(100%-4rem)] sm:order-none sm:flex-[1_1_220px]">
        {/* The link covers the row; what is above it stays its own control. */}
        <Link
          to="/sessions/$sessionId"
          params={{ sessionId: session.id }}
          className="block truncate font-semibold outline-none after:absolute after:inset-0 focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring"
        >
          {session.participants?.name ?? "No participant"}
        </Link>
        <p className="truncate text-sm text-muted-foreground">
          {[session.templates?.name, session.evaluator_name].filter(Boolean).join(" · ")}
        </p>
      </div>
      <SessionTape
        tape={tape}
        // Nothing to show before it ran, and on a phone no empty line either.
        className={cn(
          "order-last w-full sm:order-none sm:w-auto sm:max-w-[220px] sm:flex-[1_1_160px]",
          !ran && "invisible max-sm:hidden",
        )}
      />
      <span className="sm:w-[116px]">
        <StatusBadge status={session.status} />
      </span>
      <span
        className="text-sm text-muted-foreground sm:w-[84px]"
        title={ran ? ran.toLocaleString() : `Created ${new Date(session.created_at).toLocaleString()}`}
      >
        {ran ? shortDay(ran) : "Not run"}
      </span>
      <span className="text-sm text-muted-foreground sm:w-[78px] sm:text-right">
        {tape?.sus != null && (
          <>
            SUS{" "}
            <b className="font-mono text-base font-bold tabular-nums text-foreground">
              {tape.sus.toFixed(1)}
            </b>
          </>
        )}
      </span>
      {actions && <div className="relative z-10 -order-1 ml-auto sm:order-none">{actions}</div>}
    </li>
  );
}

/** Rows of the same height while the sessions are on their way. */
export function SessionRowsLoading({ rows = 5 }: { rows?: number }) {
  return (
    <ul aria-hidden="true">
      {Array.from({ length: rows }, (_, i) => (
        <li key={i} className="flex min-h-[60px] items-center gap-5 border-t px-4 py-2.5 first:border-t-0 sm:px-6">
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-36" />
            <Skeleton className="h-3 w-52 max-w-full" />
          </div>
          <Skeleton className="h-[26px] w-[104px] rounded-full" />
        </li>
      ))}
    </ul>
  );
}
