import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { PageWrapper } from "@/components/layout/page-wrapper";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useOpenSession } from "@/hooks/use-sessions";
import { useTemplateCodes, useSessionAnswerCodes } from "@/hooks/use-codes";
import { useObserverNotes } from "@/hooks/use-observer-notes";
import { useRaterScores } from "@/hooks/use-rater-scores";
import { AutoEventsSummary } from "@/components/charts/auto-events-summary";
import { ReflectionCard } from "@/components/sessions/reflection-card";
import { ModerationCard } from "@/components/sessions/moderation-card";
import {
  AnonymizeSessionDialog,
  DeleteSessionDialog,
} from "@/components/sessions/detail/session-actions";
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
import { PenLine, Play, Eye, Scale } from "lucide-react";
import { administersSus } from "@/lib/instruments";
import { participantName } from "@/lib/participant-name";
import { useAuth } from "@/hooks/use-auth";

export const Route = createFileRoute("/sessions/$sessionId/")({
  component: SessionDetailPage,
});

function SessionDetailPage() {
  const { sessionId } = Route.useParams();
  const { user } = useAuth();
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
  const { data: observerNotes } = useObserverNotes(session?.id);
  const { data: raterScores } = useRaterScores(session?.id);
  const { data: moderationEvents } = useSessionModerationEvents(session?.id);

  if (isLoading) return <p className="p-6 text-muted-foreground">Loading...</p>;
  if (!session) return <p className="p-6 text-muted-foreground">Session not found.</p>;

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
      description={`${participantName(session)} — ${session.evaluator_name}`}
      actions={
        <div className="flex flex-wrap gap-2">
          {session.status === "in_progress" && (
            <Button
              variant="outline"
              asChild
              tooltip="Watch this session live, read-only, and add timestamped notes"
            >
              <Link to="/sessions/$sessionId/observe" params={{ sessionId }}>
                <Eye className="mr-2 h-4 w-4" />
                Observe
              </Link>
            </Button>
          )}
          <Button
            variant="outline"
            asChild
            tooltip="Score the tasks yourself, without changing the recorded data, to see how far two raters agree"
          >
            <Link to="/sessions/$sessionId/corate" params={{ sessionId }}>
              <Scale className="mr-2 h-4 w-4" />
              Co-rate
            </Link>
          </Button>
          {session.status !== "completed" && session.user_id === user?.id && (
            <Button
              asChild
              tooltip="Run the session: time each task and log actions, errors and hesitations"
            >
              <Link
                to="/sessions/$sessionId/live"
                params={{ sessionId }}
              >
                <Play className="mr-2 h-4 w-4" />
                Live Mode
              </Link>
            </Button>
          )}
          <Button
            asChild
            variant="outline"
            tooltip="Correct the recorded results by hand, for example a miscounted error"
          >
            <Link
              to="/sessions/$sessionId/edit"
              params={{ sessionId }}
            >
              <PenLine className="mr-2 h-4 w-4" />
              Edit Data
            </Link>
          </Button>
          {session.status === "completed" &&
            session.participants?.is_anonymous !== true && (
              <AnonymizeSessionDialog sessionId={sessionId} />
            )}
          <DeleteSessionDialog
            sessionId={sessionId}
            onDeleted={() => navigate({ to: "/sessions" })}
          />
        </div>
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
            taskResults={taskResults}
            observerNotes={observerNotes ?? []}
            raterScores={raterScores ?? []}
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
