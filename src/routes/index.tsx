import { useEffect, useMemo, useRef } from "react";
import { createFileRoute, Link, useLocation, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { FirstStepsCard } from "@/components/dashboard/first-steps-card";
import { LandingPage } from "@/components/landing/landing-page";
import { PageWrapper } from "@/components/layout/page-wrapper";
import { SessionRow, SessionRowsLoading, type ListedSession } from "@/components/sessions/session-row";
import { TapeKey } from "@/components/sessions/session-tape";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { NoNumber, Stat } from "@/components/ui/stat";
import { StatusBadge } from "@/components/ui/status-badge";
import { useAuth } from "@/hooks/use-auth";
import { useFirstSteps } from "@/hooks/use-first-steps";
import { useParticipants } from "@/hooks/use-participants";
import { useParticipantSessions } from "@/hooks/use-participant-sessions";
import { useAverageSus, useSessionTapes } from "@/hooks/use-session-tapes";
import { useSignedOut } from "@/hooks/use-signed-out";
import { useSessions } from "@/hooks/use-sessions";
import { useTemplates } from "@/hooks/use-templates";
import { latestFirst } from "@/lib/session-date";
import type { SessionTape } from "@/lib/session-tape";
import { participantName } from "@/lib/participant-name";

export const Route = createFileRoute("/")({
  component: Home,
});

/** The dashboard, or for someone without an account what Avalux is. */
function Home() {
  return useSignedOut() ? <LandingPage /> : <Dashboard />;
}

const cardClass = "rounded-xl border bg-card shadow-sm";

/** The session that was left open, with the way back into it. */
function OpenSession({ session, tape }: { session: ListedSession; tape: SessionTape | undefined }) {
  const next = tape?.next;
  return (
    <section
      aria-label="Session in progress"
      className={`${cardClass} flex flex-wrap items-center gap-x-7 gap-y-4 px-5 py-5 sm:px-6`}
    >
      <div className="min-w-0 flex-[1_1_320px]">
        <StatusBadge status={session.status} />
        <h2 className="mt-2 text-xl font-bold">{session.templates?.name}</h2>
        <p className="text-muted-foreground">
          {participantName(session)}
          {next && `, task ${next.number} of ${tape.tasks}${next.name && `: ${next.name}`}`}
          {tape && !next && ", every task has an outcome"}
        </p>
        {tape && tape.tasks > 0 && (
          <div aria-hidden="true" className="mt-3 flex max-w-[340px] gap-1">
            {Array.from({ length: tape.tasks }, (_, i) => (
              <span
                key={i}
                className={`h-1.5 flex-1 rounded-full ${i < tape.closed ? "bg-primary" : "bg-border"}`}
              />
            ))}
          </div>
        )}
      </div>
      <Button asChild size="lg">
        <Link to="/sessions/$sessionId/live" params={{ sessionId: session.id }}>
          Resume
        </Link>
      </Button>
    </section>
  );
}

const RECENT = 5;

function Dashboard() {
  const templates = useTemplates();
  const participants = useParticipants();
  const sessionsQuery = useSessions();
  const sessions = useMemo(
    () => sessionsQuery.data && latestFirst(sessionsQuery.data as ListedSession[]),
    [sessionsQuery.data],
  );
  const { data: takingPart } = useParticipantSessions();
  const sus = useAverageSus();

  // Only one's own: a session shared by a colleague can be read, not resumed.
  const { user } = useAuth();
  const open = sessions?.filter((s) => s.status === "in_progress" && s.user_id === user?.id) ?? [];
  const recent = sessions?.slice(0, RECENT) ?? [];
  const shown = [...new Set([...open.slice(0, 1), ...recent])];
  const { data: tapes } = useSessionTapes(shown);

  // The dashboard alone holds Hide and Show; the list pages only read the plan.
  const { plan, loading: stepsLoading, hidden, hide, show } = useFirstSteps();
  const stepsShown = !!plan && !hidden;
  // The focused Hide button leaves with the card: focus goes to the totals,
  // which are on the page before and after, so the next Tab carries on there.
  const totals = useRef<HTMLDivElement>(null);
  const hideSteps = () => {
    totals.current?.focus();
    hide();
    toast("First steps hidden", {
      description: "Help, under First Steps, shows them again.",
      action: { label: "Undo", onClick: show },
    });
  };

  // Help's "Show the first steps again" opens /#first-steps. Once the account
  // is known, show them and drop the hash, so a later Hide survives a reload.
  const hash = useLocation({ select: (l) => l.hash });
  const navigate = useNavigate();
  const userId = user?.id;
  useEffect(() => {
    if (userId === undefined || hash.replace(/^#/, "") !== "first-steps") return;
    show();
    void navigate({ to: "/", search: true, replace: true });
  }, [hash, userId, show, navigate]);

  const description =
    open.length === 0
      ? "Overview of your usability testing"
      : open.length === 1
        ? "One session is still open. Pick it up where you left it."
        : `${open.length} sessions are still open. This is the latest.`;

  return (
    <PageWrapper
      title="Dashboard"
      description={description}
      actions={
        <>
          <Button asChild variant="outline">
            <Link to="/templates/new">New Template</Link>
          </Button>
          <Button asChild variant="outline">
            <Link to="/participants/new">New Participant</Link>
          </Button>
          <Button asChild>
            <Link to="/sessions/new" search={{}}>
              New Session
            </Link>
          </Button>
        </>
      }
    >
      {open.length > 0 && <OpenSession session={open[0]} tape={tapes?.[open[0].id]} />}

      {stepsShown && <FirstStepsCard plan={plan} onHide={hideSteps} />}

      <div ref={totals} tabIndex={-1} className="grid grid-cols-2 gap-4 outline-none lg:grid-cols-4">
        <Stat label="Templates" to="/templates" ready={!!templates.data}>
          {templates.data?.length}
        </Stat>
        <Stat label="Participants" to="/participants" ready={!!participants.data}>
          {participants.data?.length}
        </Stat>
        <Stat
          label="Sessions completed"
          to="/sessions"
          ready={!!sessions}
          note={`of ${sessions?.length}`}
        >
          {sessions?.filter((s) => s.status === "completed").length}
        </Stat>
        <Stat
          label="Average SUS, all templates"
          to="/analytics"
          ready={!sus.isPending}
        >
          {sus.data ? (
            sus.data.score.toFixed(1)
          ) : (
            <NoNumber>{sus.isError ? "Not read" : "None yet"}</NoNumber>
          )}
        </Stat>
      </div>

      {takingPart && takingPart.length > 0 && (
        <p className={`${cardClass} flex flex-wrap items-center justify-between gap-3 px-5 py-3 sm:px-6`}>
          <span>
            You take part in {takingPart.length === 1 ? "one session" : `${takingPart.length} sessions`} yourself.
          </span>
          <Button asChild variant="outline" size="sm">
            <Link to="/my-sessions">See them</Link>
          </Button>
        </p>
      )}

      {/* With no session yet, the first steps already say what to do. */}
      {!(stepsShown && recent.length === 0) && (
        <section className={`${cardClass} overflow-hidden`}>
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b px-4 pb-2.5 pt-3.5 sm:px-6">
            <h2 className="text-[17px] font-bold">Recent sessions</h2>
            {recent.length > 0 && (
              <div className="flex flex-wrap items-center gap-4">
                <TapeKey />
                <Button asChild variant="ghost" size="sm" className="text-primary">
                  <Link to="/sessions">All sessions</Link>
                </Button>
              </div>
            )}
          </div>
          {/* While the first steps are worked out, an empty list may be about to give way to them. */}
          {sessionsQuery.isPending || (stepsLoading && !hidden && recent.length === 0) ? (
            <SessionRowsLoading />
          ) : sessionsQuery.isError ? (
            <p className="px-6 py-8 text-center text-muted-foreground">
              The sessions could not be read. Check the connection and reload the page.
            </p>
          ) : recent.length === 0 ? (
            <EmptyState
              framed={false}
              variant="sessions"
              title="No sessions yet"
              description="A session is one participant going through one template. Create a template first, then a session."
              action={
                <Button asChild>
                  <Link to={templates.data?.length ? "/sessions/new" : "/templates/new"}>
                    {templates.data?.length ? "New Session" : "New Template"}
                  </Link>
                </Button>
              }
            />
          ) : (
            <ul>
              {recent.map((s) => (
                <SessionRow key={s.id} session={s} tape={tapes?.[s.id]} />
              ))}
            </ul>
          )}
        </section>
      )}
    </PageWrapper>
  );
}
