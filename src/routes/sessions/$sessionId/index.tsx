import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { PageWrapper } from "@/components/layout/page-wrapper";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useOpenSession } from "@/hooks/use-sessions";
import { useCodeSuggestions } from "@/hooks/use-code-suggestions";
import { openAnswers } from "@/lib/code-suggestions";
import { useTemplateCodes, useSessionAnswerCodes } from "@/hooks/use-codes";
import { useObserverNotes } from "@/hooks/use-observer-notes";
import { useRaterScores } from "@/hooks/use-rater-scores";
import { useAutoEvents } from "@/hooks/use-auto-events";
import { ReflectionCard } from "@/components/sessions/reflection-card";
import { SessionReviewCard } from "@/components/sessions/session-review-card";
import { SessionActions } from "@/components/sessions/detail/session-actions";
import {
  JoinCodeBanner,
  SessionFacts,
} from "@/components/sessions/detail/session-facts";
import { SessionGlance } from "@/components/sessions/detail/session-glance";
import { TaskResultsTable } from "@/components/sessions/detail/task-results-table";
import { EventsTab } from "@/components/sessions/detail/events-tab";
import { AnswersTab } from "@/components/sessions/detail/answers-tab";
import { QuestionnairesTab } from "@/components/sessions/detail/questionnaires-tab";
import { SessionCharts } from "@/components/sessions/detail/session-charts";
import { HowItWasRun } from "@/components/sessions/detail/how-it-was-run";
import { useSessionModerationEvents } from "@/hooks/use-moderation-events";
import { useSessionReflections } from "@/hooks/use-reflections";
import { sessionAgreement } from "@/lib/agreement";
import { summarizeModeration } from "@/lib/moderation";
import { participantName } from "@/lib/participant-name";
import { reflectionStanding } from "@/lib/reflection";
import {
  moderationResults,
  parseSessionSearch,
  primaryScores,
  questionnairesShown,
  type LedgerKey,
} from "@/lib/session-page";
import { useAuth } from "@/hooks/use-auth";
import type { ModerationEvent } from "@/lib/moderation";
import type {
  AnswerCode,
  AutoEvent,
  ObserverNote,
  RaterScore,
  SessionReflection,
  TemplateCode,
  TestSessionWithRelations,
} from "@/types";

export const Route = createFileRoute("/sessions/$sessionId/")({
  component: SessionDetailPage,
  validateSearch: parseSessionSearch,
});

function SessionDetailPage() {
  const { sessionId } = Route.useParams();
  const { show } = Route.useSearch();
  const { user, isLoading: authLoading } = useAuth();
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
  // Not waited for: its line is the last of How the session was run, and
  // appears when it is read.
  const { data: autoEvents } = useAutoEvents(session?.id);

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

  return (
    <SessionView
      key={session.id}
      session={session}
      userId={user?.id}
      codes={codes}
      answerCodes={answerCodes}
      observerNotes={observerNotes ?? []}
      raterScores={raterScores ?? []}
      moderationEvents={moderationEvents ?? []}
      reflections={reflectionsQuery.data ?? []}
      autoEvents={autoEvents ?? []}
      show={show}
    />
  );
}

/**
 * The page of one session, drawn once everything it waits for has answered.
 * Keyed by session, so the selected tab, the reflection card, typed answers,
 * a half-typed review, open dialogs and the scroll to `?show=` never carry from
 * one to the next.
 */
function SessionView({
  session,
  userId,
  codes,
  answerCodes,
  observerNotes,
  raterScores,
  moderationEvents,
  reflections,
  autoEvents,
  show,
}: {
  session: TestSessionWithRelations;
  userId: string | undefined;
  codes: TemplateCode[] | undefined;
  answerCodes: AnswerCode[] | undefined;
  observerNotes: ObserverNote[];
  raterScores: RaterScore[];
  moderationEvents: ModerationEvent[];
  reflections: SessionReflection[];
  autoEvents: AutoEvent[];
  show: LedgerKey | undefined;
}) {
  const navigate = useNavigate();
  const [tab, setTab] = useState("tasks");

  const standing = reflectionStanding({
    userId,
    sessionOwnerId: session.user_id,
    observerNotes,
    raterScores,
    reflections,
  });

  const taskResults = session.task_results?.sort(
    (a, b) => a.sort_order - b.sort_order,
  ) ?? [];

  // Kept here and not in the Answers tab, which is unmounted when another tab
  // is opened and would take the proposals with it.
  const suggestions = useCodeSuggestions({
    sessionId: session.id,
    answers: openAnswers(session, taskResults),
    codes: codes ?? [],
    appliedTo: (answerId) =>
      new Set(
        (answerCodes ?? [])
          .filter((ac) => (ac.task_question_answer_id ?? ac.interview_answer_id) === answerId)
          .map((ac) => ac.code_id),
      ),
  });

  // How the session was run. The corrections only once it is completed; the
  // table marks each reset task, counted by task (a reset of a task since
  // removed from the protocol marks no row).
  const completed = session.status === "completed";
  const summary = completed
    ? summarizeModeration({
        events: moderationEvents,
        results: moderationResults(taskResults),
      })
    : null;
  const resets = new Map<string, number>();
  for (const r of summary?.resets ?? []) {
    if (r.taskId) resets.set(r.taskId, (resets.get(r.taskId) ?? 0) + 1);
  }
  const agreements = sessionAgreement(primaryScores(taskResults), raterScores);

  const showQuestionnaires = questionnairesShown({
    instruments: session.templates?.instruments,
    customInstruments: session.templates?.custom_instruments,
    susAnswers: session.sus_answers?.length ?? 0,
    instrumentAnswers: session.instrument_answers?.length ?? 0,
  });
  // Practice tasks are never charted.
  const showCharts = taskResults.some((tr) => !tr.template_tasks.is_practice);
  // Those two can go while selected (a refetch), which would leave no tab
  // selected and nothing under the tabs.
  if ((tab === "questionnaires" && !showQuestionnaires) || (tab === "charts" && !showCharts)) {
    setTab("tasks");
  }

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
          userId={userId}
          onDeleted={() => navigate({ to: "/sessions" })}
        />
      }
    >
      {session.join_code && (
        <JoinCodeBanner joinCode={session.join_code} />
      )}

      <SessionFacts session={session} />

      {completed && (
        <SessionGlance taskResults={taskResults} susAnswers={session.sus_answers ?? []} />
      )}

      {completed && (
        <ReflectionCard
          sessionId={session.id}
          sessionOwnerId={session.user_id}
          inOrganization={session.org_id !== null}
          standing={standing}
          taskResults={taskResults}
          observerNotes={observerNotes}
          moderationEvents={moderationEvents}
        />
      )}

      <Tabs value={tab} onValueChange={setTab}>
        {/* Names what the tabs hold, so their headings have a parent. */}
        <h2 className="sr-only">Results</h2>
        {/* Tighter beside the sidebar, where the five would not fit a line. */}
        <TabsList className="!h-auto w-full flex-wrap justify-start gap-1 p-1.5 sm:w-fit sm:max-lg:gap-0.5 sm:max-lg:*:px-1.5">
          <TabsTrigger value="tasks">Tasks</TabsTrigger>
          <TabsTrigger value="events">Errors and hesitations</TabsTrigger>
          <TabsTrigger value="answers">Answers</TabsTrigger>
          {showQuestionnaires && (
            <TabsTrigger value="questionnaires">Questionnaires</TabsTrigger>
          )}
          {showCharts && <TabsTrigger value="charts">Charts</TabsTrigger>}
        </TabsList>

        <TabsContent value="tasks">
          <TaskResultsTable taskResults={taskResults} resets={resets} />
        </TabsContent>

        <TabsContent value="events">
          <EventsTab taskResults={taskResults} />
        </TabsContent>

        <TabsContent value="answers">
          <AnswersTab
            session={session}
            taskResults={taskResults}
            codes={codes}
            answerCodes={answerCodes}
            suggestions={suggestions}
          />
        </TabsContent>

        {showQuestionnaires && (
          <TabsContent value="questionnaires">
            <QuestionnairesTab session={session} />
          </TabsContent>
        )}

        {showCharts && (
          <TabsContent value="charts">
            <SessionCharts taskResults={taskResults} />
          </TabsContent>
        )}
      </Tabs>

      {/* It never scrolls past a reflection the viewer still owes; a session
          not completed shows none. */}
      <HowItWasRun
        completed={completed}
        summary={summary}
        notes={observerNotes}
        agreements={agreements}
        autoEvents={autoEvents}
        evaluatorActionTotal={taskResults.reduce(
          (sum, tr) => sum + (tr.action_count ?? 0),
          0,
        )}
        sessionStartedAt={session.started_at}
        show={show}
        scroll={!(completed && standing.owed)}
      />

      {completed && <SessionReviewCard session={session} taskResults={taskResults} />}
    </PageWrapper>
  );
}
