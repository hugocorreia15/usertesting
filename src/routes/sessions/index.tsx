import { useMemo, useRef, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ExternalLink, MoreHorizontal, Play, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { PageWrapper } from "@/components/layout/page-wrapper";
import { SessionPages } from "@/components/layout/page-switch";
import { SessionRow, SessionRowsLoading, type ListedSession } from "@/components/sessions/session-row";
import { SessionsEmpty } from "@/components/sessions/sessions-empty";
import { TapeKey } from "@/components/sessions/session-tape";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { useAuth } from "@/hooks/use-auth";
import { useFirstSteps } from "@/hooks/use-first-steps";
import { useSessionTapes } from "@/hooks/use-session-tapes";
import { useDeleteSession, useSessions, useSessionsRealtime } from "@/hooks/use-sessions";
import type { SessionStatus } from "@/lib/constants";
import { readyTemplate, studentProject } from "@/lib/first-steps";
import { latestFirst } from "@/lib/session-date";
import { participantName } from "@/lib/participant-name";

export const Route = createFileRoute("/sessions/")({
  component: SessionsPage,
});

type Filter = "all" | SessionStatus;

const FILTERS: { value: Filter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "in_progress", label: "In progress" },
  { value: "completed", label: "Completed" },
  { value: "planned", label: "Planned" },
];

function SessionsPage() {
  const query = useSessions();
  const sessions = useMemo(
    () => query.data && latestFirst(query.data as ListedSession[]),
    [query.data],
  );
  useSessionsRealtime();
  const deleteSession = useDeleteSession();
  const navigate = useNavigate();
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<ListedSession | null>(null);

  const { data: tapes } = useSessionTapes(sessions ?? [], { refresh: true });
  const { user } = useAuth();
  const { plan, loading: stepsLoading } = useFirstSteps();
  // The menu closes as the dialog opens, so the dialog cannot know by itself
  // where the keyboard was.
  const menuButton = useRef<HTMLButtonElement | null>(null);

  const wanted = search.trim().toLowerCase();
  const shown = sessions?.filter(
    (s) =>
      (filter === "all" || s.status === filter) &&
      [participantName(s), s.templates?.name, s.evaluator_name]
        .join(" ")
        .toLowerCase()
        .includes(wanted),
  );

  return (
    <PageWrapper
      help="sessions"
      title="Sessions"
      description="Every session, with the day it ran and its result."
      actions={
        <Button asChild>
          <Link to="/sessions/new" search={{}}>
            <Plus className="h-4 w-4" />
            New Session
          </Link>
        </Button>
      }
    >
      <SessionPages />

      {sessions && sessions.length > 0 && (
        <div className="flex flex-wrap items-center gap-2.5">
          <Input
            type="search"
            aria-label="Search sessions"
            placeholder="Search by person, template or evaluator"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-10 flex-[1_1_240px]"
          />
          <Segmented label="State" options={FILTERS} value={filter} onChange={setFilter} />
        </div>
      )}

      {query.isError && !sessions ? (
        <p className="text-muted-foreground">
          The sessions could not be read. Check the connection and reload the page.
        </p>
      ) : sessions?.length === 0 && !stepsLoading ? (
        <SessionsEmpty ready={readyTemplate(plan)} student={studentProject(plan)} />
      ) : (
        <section aria-label="Sessions" className="overflow-hidden rounded-xl border bg-card shadow-sm">
          {/* An empty list stays loading until the first steps know what it should say next. */}
          {!shown || (sessions?.length === 0 && stepsLoading) ? (
            <SessionRowsLoading rows={8} />
          ) : shown.length === 0 ? (
            <EmptyState
              framed={false}
              variant="sessions"
              title="No session matches"
              description="Try another name, or choose All."
              action={
                <Button
                  variant="outline"
                  onClick={() => {
                    setSearch("");
                    setFilter("all");
                  }}
                >
                  Show all sessions
                </Button>
              }
            />
          ) : (
            <>
              <div className="flex items-center justify-between gap-4 border-b px-4 py-2.5 sm:px-6">
                <p className="text-sm text-muted-foreground" role="status">
                  {shown.length === 1 ? "1 session" : `${shown.length} sessions`}
                </p>
                <TapeKey />
              </div>
              <ul>
                {shown.map((s) => (
                  <SessionRow
                    key={s.id}
                    session={s}
                    tape={tapes?.[s.id]}
                    actions={
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon"
                            onFocus={(e) => {
                              menuButton.current = e.currentTarget;
                            }}
                            aria-label={`Actions for ${participantName(s)}`}
                          >
                            <MoreHorizontal className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          {s.status !== "completed" && s.user_id === user?.id && (
                            <DropdownMenuItem
                              onSelect={() =>
                                navigate({ to: "/sessions/$sessionId/live", params: { sessionId: s.id } })
                              }
                            >
                              <Play />
                              {s.status === "planned" ? "Run" : "Resume"}
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuItem
                            onSelect={() =>
                              navigate({ to: "/sessions/$sessionId", params: { sessionId: s.id } })
                            }
                          >
                            <ExternalLink />
                            Open
                          </DropdownMenuItem>
                          <DropdownMenuItem variant="destructive" onSelect={() => setDeleteTarget(s)}>
                            <Trash2 />
                            Delete
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    }
                  />
                ))}
              </ul>
            </>
          )}
        </section>
      )}

      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        returnFocus={menuButton}
        title="Delete session"
        description={`Delete the session of ${deleteTarget ? participantName(deleteTarget) : "this participant"} with everything recorded in it? This action cannot be undone.`}
        onConfirm={() => {
          if (!deleteTarget) return;
          deleteSession.mutate(deleteTarget.id, {
            onSuccess: () => toast.success("Session deleted"),
            onError: () => toast.error("Failed to delete"),
          });
        }}
      />
    </PageWrapper>
  );
}
