import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { PageWrapper } from "@/components/layout/page-wrapper";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useOpenSession } from "@/hooks/use-sessions";
import { useTemplateCodes, useSessionAnswerCodes } from "@/hooks/use-codes";
import { useObserverNotes } from "@/hooks/use-observer-notes";
import { useRaterScores } from "@/hooks/use-rater-scores";
import { AutoEventsSummary } from "@/components/charts/auto-events-summary";
import { ReflectionCard } from "@/components/sessions/reflection-card";
import { ModerationCard } from "@/components/sessions/moderation-card";
import { SessionActions } from "@/components/sessions/detail/session-actions";
import {
  JoinCodeBanner,
  SessionFacts,
} from "@/components/sessions/detail/session-facts";
import { SessionGlance } from "@/components/sessions/detail/session-glance";
import { TaskResultsTable } from "@/components/sessions/detail/task-results-table";
import {
  ErrorLogPanel,
  EventTimelines,
  HesitationsPanel,
} from "@/components/sessions/detail/events-tab";
import {
  InterviewPanel,
  QuestionsPanel,
} from "@/components/sessions/detail/answers-tab";
import { QuestionnairesTab } from "@/components/sessions/detail/questionnaires-tab";
import { SessionCharts } from "@/components/sessions/detail/session-charts";
import {
  AgreementCard,
  ObserverNotesCard,
} from "@/components/sessions/detail/how-it-was-run";
import { useSessionModerationEvents } from "@/hooks/use-moderation-events";
import { useSessionReflections } from "@/hooks/use-reflections";
import { administersSus } from "@/lib/instruments";
import { participantName } from "@/lib/participant-name";
import { reflectionStanding } from "@/lib/reflection";
import { useAuth } from "@/hooks/use-auth";

export const Route = createFileRoute("/sessions/$sessionId/")({
  component: SessionDetailPage,
});

function SessionDetailPage() {
  const { sessionId } = Route.useParams();
  const { user, isLoading: authLoading } = useAuth();
  const navigate = useNavigate();
  const { data: session, isLoading } = useOpenSession(sessionId);

  // Qualitative coding: the code book + every tag on this session's answers
  const { data: codes } = useTemplateCodes(session?.template_id);
  const taskAnswerIds =
    session?.task_results?.flatMap((tr) =>
      (tr.task_question_answers ?? []).map((a) => a.id),
    ) ?? [];
  const interviewAnswerIds =
    session?.interview_answers?.map((a) => a.id) ?? [];
  const { data: answerCodes } = useSessionAnswerCodes(
    session?.id,
    taskAnswerIds,
    interviewAnswerIds,
  );
  const reflectionsQuery = useSessionReflections(session?.id);
  const notesQuery = useObserverNotes(session?.id);
  const scoresQuery = useRaterScores(session?.id);
  const moderationQuery = useSessionModerationEvents(session?.id);
  const observerNotes = notesQuery.data;
  const raterScores = scoresQuery.data;
  const moderationEvents = moderationQuery.data;

  // Whether a reflection is owed depends on the reflections, the notes and the
  // scores; the corrections decide what the results are read with. Drawing
  // before they answer would push the results down a moment later. A query
  // that failed has answered, so the page still opens, and a query that has
  // answered once stays answered: a failed one has no data, so each refetch
  // (window focus, reconnect, a save's invalidate) makes it "pending" again,
  // and closing the gate then would unmount the page and any unsaved text.
  // The signed-in user is waited for too: on a reload the page can be drawn
  // before it is known, and the reflection card's open state is decided once,
  // from who is reading.
  const ready =
    !isLoading &&
    !authLoading &&
    [reflectionsQuery, notesQuery, scoresQuery, moderationQuery].every(
      (q) => q.status !== "pending" || q.isFetched,
    );

  if (isLoading) return <p className="p-6 text-muted-foreground">Loading...</p>;
  // Before `ready`: without a session the four queries never start, and would
  // stay pending, never fetched, for good.
  if (!session) return <p className="p-6 text-muted-foreground">Session not found.</p>;
  if (!ready) return <p className="p-6 text-muted-foreground">Loading...</p>;

  const standing = reflectionStanding({
    userId: user?.id,
    sessionOwnerId: session.user_id,
    observerNotes: observerNotes ?? [],
    raterScores: raterScores ?? [],
    reflections: reflectionsQuery.data ?? [],
  });

  const taskResults = session.task_results?.sort(
    (a, b) => a.sort_order - b.sort_order,
  ) ?? [];

  // SUS is opt-in per template (migration 049). Answers already collected keep
  // the tab visible even if the template later opts out, so no recorded data
  // becomes unreachable.
  const showSusTab =
    administersSus(session.templates?.instruments) ||
    (session.sus_answers?.length ?? 0) > 0;

  return (
    <PageWrapper help="sessions"
      title={session.templates.name}
      description={[
        participantName(session),
        session.evaluator_name && `run by ${session.evaluator_name}`,
      ]
        .filter(Boolean)
        .join(", ")}
      actions={
        <SessionActions
          session={session}
          userId={user?.id}
          onDeleted={() => navigate({ to: "/sessions" })}
        />
      }
    >
      {session.join_code && (
        <JoinCodeBanner joinCode={session.join_code} />
      )}

      <SessionFacts session={session} />

      {session.status === "completed" && (
        <SessionGlance taskResults={taskResults} susAnswers={session.sus_answers ?? []} />
      )}

      {session.status === "completed" && (
        <div className="mb-6">
          <ReflectionCard
            sessionId={session.id}
            sessionOwnerId={session.user_id}
            standing={standing}
            taskResults={taskResults}
            observerNotes={observerNotes ?? []}
            moderationEvents={moderationEvents ?? []}
          />
          <div className="mt-6">
            <ModerationCard events={moderationEvents ?? []} taskResults={taskResults} />
          </div>
        </div>
      )}

      <Tabs defaultValue="tasks">
        <TabsList className="!h-auto w-full flex-wrap justify-start gap-1 p-1.5 sm:w-fit">
          <TabsTrigger value="tasks">Task Results</TabsTrigger>
          <TabsTrigger value="questions">Questions</TabsTrigger>
          <TabsTrigger value="errors">Error Log</TabsTrigger>
          <TabsTrigger value="hesitations">Hesitations</TabsTrigger>
          <TabsTrigger value="interview">Interview</TabsTrigger>
          {showSusTab && <TabsTrigger value="sus">SUS</TabsTrigger>}
        </TabsList>

        <TabsContent value="tasks">
          <div className="space-y-6">
            <TaskResultsTable taskResults={taskResults} />

            <EventTimelines taskResults={taskResults} />

            <AutoEventsSummary
              sessionId={session.id}
              sessionStartedAt={session.started_at}
              evaluatorActionTotal={taskResults.reduce(
                (sum, tr) => sum + (tr.action_count ?? 0),
                0,
              )}
            />

            {(raterScores?.length ?? 0) > 0 && (
              <AgreementCard
                taskResults={taskResults}
                raterScores={raterScores!}
              />
            )}

            {(observerNotes?.length ?? 0) > 0 && (
              <ObserverNotesCard notes={observerNotes!} />
            )}

            <SessionCharts taskResults={taskResults} />
          </div>
        </TabsContent>

        <TabsContent value="questions">
          <QuestionsPanel
            session={session}
            taskResults={taskResults}
            codes={codes}
            answerCodes={answerCodes}
          />
        </TabsContent>

        <TabsContent value="errors">
          <ErrorLogPanel taskResults={taskResults} />
        </TabsContent>

        <TabsContent value="hesitations">
          <HesitationsPanel taskResults={taskResults} />
        </TabsContent>

        <TabsContent value="interview">
          <InterviewPanel
            session={session}
            codes={codes}
            answerCodes={answerCodes}
          />
        </TabsContent>

        <TabsContent value="sus">
          <QuestionnairesTab session={session} />
        </TabsContent>
      </Tabs>
    </PageWrapper>
  );
}
