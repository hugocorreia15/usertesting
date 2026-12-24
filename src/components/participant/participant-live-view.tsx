import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { setSessionContext } from "@/lib/monitoring";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { MediaCapture } from "@/components/live/media-capture";
import { SusQuestionnaire } from "@/components/live/sus-questionnaire";
import { participantStep } from "@/lib/participant-live";
import { administersSus, type InstrumentDef } from "@/lib/instruments";
import { susAnswered } from "@/lib/sus";
import { administeredDefs, nextDef } from "@/lib/questionnaires";
import { CheckCircle2, Clock, Loader2 } from "lucide-react";
import {
  useParticipantLiveSession,
  useSubmitParticipantAnswers,
  useCreateParticipantSusAnswers,
  useSubmitInstrumentAnswers,
  useUpdateParticipantInterviewAnswer,
  type ParticipantLiveTaskResult,
} from "@/hooks/use-participant-sessions";
import type { TaskQuestion } from "@/types";
import { useLang, format, type Dict } from "@/lib/i18n";
import { toast } from "sonner";

import { afterQuestions, duringQuestions } from "@/lib/answer-timing";
import { useDuringAnswers } from "@/hooks/use-during-answers";
import { ClosingQuestionnaires, ClosingStep, LockedWhile, formKey } from "./closing-questionnaires";
import { DuringTaskFields, NumberAnswerField } from "./during-task-fields";
import { hasUnansweredQuestions } from "@/lib/session-gating";
interface ParticipantLiveViewProps {
  sessionId: string;
  /** The join page makes room while the during-task fields are on screen. */
  onDuringFieldsShown?: (shown: boolean) => void;
}

/** How long a questionnaire may be on its way before the page says so. */
const SLOW_SAVE_MS = 8000;

// Stable, so the hook does not see a new list on every render while loading.
const NO_TASKS: ParticipantLiveTaskResult[] = [];

export function ParticipantLiveView({ sessionId, onDuringFieldsShown }: ParticipantLiveViewProps) {
  const { data: session, isLoading, refresh, reloadDefinitions } = useParticipantLiveSession(sessionId);
  const { dict } = useLang();

  // Monitoring context: opaque ids only (no participant data)
  useEffect(() => {
    if (session) {
      setSessionContext({
        sessionId: session.id,
        templateId: session.template_id,
        role: "participant",
      });
    }
  }, [session]);
  const submitAnswers = useSubmitParticipantAnswers();
  const createSusAnswers = useCreateParticipantSusAnswers();
  const updateInterviewAnswer = useUpdateParticipantInterviewAnswer();
  // The reset_at each task had when it was answered: a reset and a new close
  // can both happen between two polls, so the task is never seen open and only
  // this tells that the old answer no longer counts.
  const [answeredTasks, setAnsweredTasks] = useState<Map<string, string | null>>(
    new Map(),
  );
  const [susSubmitted, setSusSubmitted] = useState(false);
  const [submittedInstruments, setSubmittedInstruments] = useState<Set<string>>(
    new Set(),
  );
  const submitInstrument = useSubmitInstrumentAnswers();
  /** By formKey, so one that is put back, with another revision, is asked. */
  const [removedForms, setRemovedForms] = useState<Set<string>>(new Set());
  /** The closing step whose answers are on their way. */
  const [sending, setSending] = useState<
    { step: "interview" } | { step: "sus" } | { step: "instrument"; def: InstrumentDef } | null
  >(null);
  const isSending = sending !== null;
  const [slowSave, setSlowSave] = useState(false);
  useEffect(() => {
    if (!isSending) return;
    const timer = setTimeout(() => setSlowSave(true), SLOW_SAVE_MS);
    return () => {
      clearTimeout(timer);
      setSlowSave(false);
    };
  }, [isSending]);
  const [interviewDone, setInterviewDone] = useState(false);

  const sessionTaskResults = session?.task_results;
  const taskResults = useMemo(
    () =>
      sessionTaskResults
        ? [...sessionTaskResults].sort((a, b) => a.sort_order - b.sort_order)
        : NO_TASKS,
    [sessionTaskResults],
  );
  const isAnswered = (tr: ParticipantLiveTaskResult) =>
    answeredTasks.has(tr.id) && answeredTasks.get(tr.id) === (tr.reset_at ?? null);

  // Task needing participant answers: closed by the evaluator and not yet answered
  const pendingTask = taskResults.find((tr) => {
    // Observer must have finished this task (has seq_rating or completion_status)
    if (!tr.completion_status) return false;
    // Skip if already answered in this session
    if (isAnswered(tr)) return false;
    // Same rule the evaluator's gate uses, so the two cannot disagree about
    // whether a task is still waiting on this participant.
    return hasUnansweredQuestions(
      tr.template_tasks?.task_questions,
      tr.task_question_answers,
    );
  });

  // For ClosingStep: every screen before the closing steps counts as one.
  const lastScreen = useRef<string | null>(null);
  useEffect(() => {
    if (session && (pendingTask || session.status !== "completed")) lastScreen.current = "tasks";
  });

  // The task the evaluator is running, which the participant reads and, when
  // it has during-task questions, answers on the keypad. An earlier task's
  // unanswered form comes first: the evaluator is blocked until it is answered.
  const activeTask =
    session?.status === "in_progress" && !pendingTask
      ? (taskResults[session.current_task_index] ??
        taskResults.find((tr) => !tr.completion_status))
      : undefined;
  const duringTask =
    activeTask &&
    !activeTask.completion_status &&
    duringQuestions(activeTask.template_tasks?.task_questions).length > 0
      ? activeTask
      : null;

  // Before any early return: sending goes on after the fields have closed.
  const during = useDuringAnswers({
    taskResults,
    activeTaskResultId: duringTask?.id ?? null,
    refresh,
    // So the field leaves the screen instead of taking more numbers.
    onQuestionGone: reloadDefinitions,
  });

  const fieldsShown = !!duringTask;
  useLayoutEffect(() => {
    if (!fieldsShown) return;
    onDuringFieldsShown?.(true);
    // The cookie banner moves to the top so it never covers the keypad.
    document.documentElement.dataset.keypad = "on";
    return () => {
      onDuringFieldsShown?.(false);
      delete document.documentElement.dataset.keypad;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fieldsShown]);

  // A closing step held back by the connection, or that takes long on
  // it, says so by its button.
  const saveWaiting =
    updateInterviewAnswer.isPaused || createSusAnswers.isPaused || submitInstrument.isPaused || slowSave;

  // Answers still on the way after the fields are gone are told on every
  // screen. Always a fragment, so a form does not remount when this appears.
  const withNotice = (screen: ReactNode) => (
    <>
      {screen}
      {/* After the content and sticky to the window's bottom, so it appearing
          or going away moves nothing the participant is looking at. */}
      {during.hasUnsent && !saveWaiting && (
        <p className="sticky bottom-3 z-10 mt-4 rounded-md border border-amber-500/50 bg-amber-50 px-3 py-2 text-sm text-amber-950 dark:bg-amber-950 dark:text-amber-50">
          {dict.live.stepsUnsent}
        </p>
      )}
    </>
  );

  if (isLoading || !session) {
    return (
      <div className="flex items-center justify-center gap-2 pt-12">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        <p className="text-muted-foreground">{dict.live.loadingSession}</p>
      </div>
    );
  }

  // There used to be an early return here that showed "session complete" as
  // soon as the session was completed and SUS was satisfied. On a template
  // that does not administer SUS that was the moment the evaluator finished
  // the last task, because the cockpit marks the session completed straight
  // after the last SEQ rating, so the participant was sent away before
  // answering that task's questions, the interview, or any other instrument.
  // participantStep below already orders every step, pending task first, and
  // owns the thank-you screen; nothing may end the session ahead of it.

  const totalTasks = taskResults.length;

  // Waiting for session to start
  if (session.status === "planned") {
    return withNotice(
      <Card className="mx-auto max-w-md">
        <CardContent className="flex flex-col items-center gap-4 pt-6">
          <Clock className="h-12 w-12 animate-pulse text-muted-foreground" />
          <p className="text-lg font-medium">{dict.live.waitingEvaluator}</p>
          <p className="text-center text-sm text-muted-foreground">
            {dict.live.waitingEvaluatorHint}
          </p>
          <p className="text-xs text-muted-foreground">
            {format(dict.live.tasksScheduled, { n: totalTasks })}
          </p>
        </CardContent>
      </Card>
    );
  }

  // A reset puts the task back to open with no answers. Without forgetting it
  // here the old "answered" mark would hide its questions the next time it is
  // closed, and the evaluator would wait until the participant reloaded.
  if (taskResults.some((tr) => answeredTasks.has(tr.id) && (!tr.completion_status || !isAnswered(tr)))) {
    setAnsweredTasks(
      (prev) =>
        new Map(
          [...prev].filter(([id]) => {
            const tr = taskResults.find((t) => t.id === id);
            return !!tr?.completion_status && isAnswered(tr);
          }),
        ),
    );
  }

  const completedByObserver = taskResults.filter(
    (tr) => tr.completion_status,
  ).length;
  const answeredByParticipant = taskResults.filter((tr) => {
    // No questions to answer counts as answered, and the rule is the
    // evaluator's, so the two counters cannot drift apart.
    return (
      isAnswered(tr) ||
      !hasUnansweredQuestions(
        tr.template_tasks?.task_questions,
        tr.task_question_answers,
      )
    );
  }).length;

  const handleSubmit = async (
    taskResult: ParticipantLiveTaskResult,
    answers: Record<
      string,
      {
        question_id: string;
        answer_text?: string | null;
        selected_options?: string[] | null;
        rating_value?: number | null;
        media_url?: string | null;
        number_value?: number | null;
      }
    >,
  ) => {
    try {
      await submitAnswers.mutateAsync({
        task_result_id: taskResult.id,
        answers: Object.values(answers),
      });
      setAnsweredTasks((prev) =>
        new Map(prev).set(taskResult.id, taskResult.reset_at ?? null),
      );
    } catch (e) {
      // Without this the rejection was unhandled: nothing was shown and the
      // form stayed put, so the only feedback was the button doing nothing.
      toast.error(e instanceof Error ? e.message : dict.live.answersFailed);
    }
  };

  // Only show interview/SUS after observer has marked the session as completed
  const sessionCompleted = session.status === "completed";
  const hasSusAnswers = susAnswered(session.sus_answers?.length ?? 0) || susSubmitted;
  // SUS is opt-in per template since migration 049. A template that does not
  // administer it skips straight from the interview to the remaining
  // instruments, so "satisfied" is what the flow below branches on.
  const susEnabled = administersSus(session.templates?.instruments);

  // Interview questions
  const interviewQuestions = [...(session.templates?.template_questions ?? [])].sort(
    (a, b) => a.sort_order - b.sort_order,
  );
  const interviewAnswers = session.interview_answers ?? [];
  const hasInterviewQuestions = interviewQuestions.length > 0;
  // Check each question has a non-empty answer. `interviewAnswers.every`
  // returns true on an empty array, which was previously skipping the
  // whole interview step whenever no skeleton rows were visible.
  const allInterviewAnswered =
    interviewDone ||
    (hasInterviewQuestions &&
      interviewQuestions.every((q) => {
        const a = interviewAnswers.find((x) => x.question_id === q.id);
        return !!a?.answer_text;
      }));

  const handleInterviewSubmit = async (
    answers: { question_id: string; answer_text: string }[],
  ) => {
    setSending({ step: "interview" });
    try {
      // Those saved before one fails are saved again, which changes nothing.
      for (const answer of answers) {
        await updateInterviewAnswer.mutateAsync({ session_id: sessionId, ...answer });
      }
      setInterviewDone(true);
    } catch {
      toast.error(dict.live.answersFailed);
    } finally {
      setSending(null);
    }
  };

  const handleSusSubmit = async (
    answers: { question_number: number; score: number }[],
  ) => {
    setSending({ step: "sus" });
    try {
      await createSusAnswers.mutateAsync({ session_id: sessionId, answers });
      setSusSubmitted(true);
    } catch {
      toast.error(dict.live.answersFailed);
    } finally {
      setSending(null);
    }
  };

  // The questionnaires after SUS: NASA-TLX, UEQ-S and the evaluator's own.
  // Every version goes in, or whoever answered an earlier one is asked again.
  const closingDefs = administeredDefs(
    session.templates?.instruments,
    session.templates?.custom_instruments,
  ).filter((def) => !removedForms.has(formKey(def)));
  const instrumentRows = session.instrument_answers ?? [];

  if (!pendingTask || sending) {
    // participantStep owns the ordering: nothing that closes a session may be
    // shown while it is still running, and the closing steps run interview,
    // then SUS, then the remaining instruments, then thanks. A step whose
    // answers are on their way stays, whatever is read meanwhile.
    const step = sending?.step ?? participantStep({
      hasPendingTask: false,
      sessionCompleted,
      hasInterviewQuestions,
      interviewAnswered: allInterviewAnswered,
      susEnabled,
      susAnswered: hasSusAnswers,
      hasNextInstrument: !!nextDef(closingDefs, instrumentRows, submittedInstruments),
    });

    if (step === "interview") {
      return withNotice(
        <ClosingStep id="interview" lastScreen={lastScreen}>
          <LockedWhile sending={isSending} waiting={saveWaiting}>
            <InterviewQuestionsForm
              questions={interviewQuestions}
              existingAnswers={interviewAnswers}
              onSubmit={handleInterviewSubmit}
              submitting={isSending}
            />
          </LockedWhile>
        </ClosingStep>
      );
    }

    if (step === "sus") {
      return withNotice(
        <ClosingStep id="sus" lastScreen={lastScreen}>
          <LockedWhile sending={isSending} waiting={saveWaiting}>
            <SusQuestionnaire onSubmit={handleSusSubmit} submitting={isSending} />
          </LockedWhile>
        </ClosingStep>
      );
    }

    if (step === "instrument") {
      return withNotice(
        <ClosingQuestionnaires
          sessionId={sessionId}
          defs={closingDefs}
          rows={instrumentRows}
          submitted={submittedInstruments}
          save={submitInstrument.mutateAsync}
          waiting={saveWaiting}
          sending={sending?.step === "instrument" ? sending.def : null}
          onSending={(def) => setSending(def && { step: "instrument", def })}
          lastScreen={lastScreen}
          onDone={(def) => setSubmittedInstruments((prev) => new Set(prev).add(def.key))}
          onRemoved={(def) => setRemovedForms((prev) => new Set(prev).add(formKey(def)))}
          refresh={refresh}
          reloadDefinitions={reloadDefinitions}
        />
      );
    }

    if (step === "thank-you" && during.hasUnsent) {
      // participantStep stays the evaluator's rule; the thank-you is held here.
      return (
        <ClosingStep id="sending-last" lastScreen={lastScreen}>
          <Card className="mx-auto max-w-md">
            <CardContent className="flex flex-col items-center gap-4 pt-6">
              <Loader2 className="h-8 w-8 animate-spin text-primary" />
              <h2 className="text-center text-lg font-medium">{dict.live.stepsSendingLast}</h2>
              <p className="text-center text-sm text-muted-foreground">{dict.live.stepsUnsent}</p>
            </CardContent>
          </Card>
        </ClosingStep>
      );
    }

    if (step === "thank-you") {
      return (
        <ClosingStep id="thank-you" lastScreen={lastScreen}>
          <Card className="mx-auto max-w-md">
            <CardContent className="flex flex-col items-center gap-4 pt-6">
              <CheckCircle2 className="h-12 w-12 text-green-500" />
              <h2 className="text-lg font-medium">{dict.live.thankYou}</h2>
              <p className="text-center text-sm text-muted-foreground">
                {dict.live.allDoneHint}
              </p>
            </CardContent>
          </Card>
        </ClosingStep>
      );
    }

    // Session in progress: surface the task the evaluator is currently
    // running so the participant can read it without the evaluator
    // narrating. Follows the evaluator's persisted current_task_index.
    if (session.status === "in_progress") {
      if (activeTask && duringTask) {
        return (
          <DuringTaskFields
            key={duringTask.id}
            questions={duringQuestions(duringTask.template_tasks.task_questions)}
            values={during.values}
            onChange={during.setAnswer}
            onLeaveField={during.flush}
            status={during.status}
            resetAt={duringTask.reset_at ?? null}
            header={
              <div className="min-w-0">
                <p className="text-xl leading-snug text-muted-foreground">
                  {format(dict.live.taskOf, {
                    i: duringTask.sort_order + 1,
                    n: totalTasks,
                  })}
                </p>
                <h2 className="text-xl font-semibold leading-snug">{duringTask.template_tasks.name}</h2>
                {duringTask.template_tasks.description && (
                  <p className="mt-1 text-xl leading-snug text-muted-foreground">
                    {duringTask.template_tasks.description}
                  </p>
                )}
              </div>
            }
          />
        );
      }
      if (activeTask) {
        return withNotice(
          <div className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs text-muted-foreground">
                  {format(dict.live.taskOf, {
                    i: activeTask.sort_order + 1,
                    n: totalTasks,
                  })}
                </p>
                <h2 className="text-xl font-semibold">
                  {activeTask.template_tasks.name}
                </h2>
                {activeTask.template_tasks.description && (
                  <p className="mt-1 text-sm text-muted-foreground">
                    {activeTask.template_tasks.description}
                  </p>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <Badge variant="secondary">
                  {format(dict.live.done, {
                    done: completedByObserver,
                    total: totalTasks,
                  })}
                </Badge>
              </div>
            </div>
            <Card className="mx-auto">
              <CardContent className="flex flex-col items-center gap-3 pt-6">
                <Loader2 className="h-7 w-7 animate-spin text-primary" />
                <p className="text-center text-sm text-muted-foreground">
                  {dict.live.workThrough}
                </p>
              </CardContent>
            </Card>
          </div>
        );
      }
    }

    // Waiting for observer to finish more tasks
    return withNotice(
      <Card className="mx-auto max-w-md">
        <CardContent className="flex flex-col items-center gap-4 pt-6">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
          <p className="text-lg font-medium">{dict.live.waitingNextTask}</p>
          <p className="text-center text-sm text-muted-foreground">
            {dict.live.waitingNextTaskHint}
          </p>
          <div className="flex gap-4 text-xs text-muted-foreground">
            <span>
              {dict.live.tasksCompleted}: {completedByObserver}/{totalTasks}
            </span>
            <span>
              {dict.live.answered}: {answeredByParticipant}/{totalTasks}
            </span>
          </div>
        </CardContent>
      </Card>
    );
  }

  // Show questions for the pending task
  // Fields answered during the task are already saved. This form submits every
  // question it shows, so showing one would overwrite it with nothing.
  const questions = afterQuestions(pendingTask.template_tasks?.task_questions);

  return withNotice(
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">
            {format(dict.live.taskOf, {
              i: pendingTask.sort_order + 1,
              n: totalTasks,
            })}
          </p>
          <h2 className="text-xl font-semibold">
            {pendingTask.template_tasks.name}
          </h2>
          {pendingTask.template_tasks.description && (
            <p className="mt-1 text-sm text-muted-foreground">
              {pendingTask.template_tasks.description}
            </p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Badge variant="secondary">
            {format(dict.live.tasksDone, {
              done: completedByObserver,
              total: totalTasks,
            })}
          </Badge>
        </div>
      </div>

      <TaskQuestionForm
        questions={questions}
        storagePath={`${session.user_id}/${session.id}/${pendingTask.id}`}
        submitting={submitAnswers.isPending}
        onSubmit={(answers) => handleSubmit(pendingTask, answers)}
      />
    </div>
  );
}

// ── Inline question form (not a dialog) ──

function TaskQuestionForm({
  questions,
  storagePath,
  submitting,
  onSubmit,
}: {
  questions: TaskQuestion[];
  storagePath: string;
  submitting: boolean;
  onSubmit: (
    answers: Record<
      string,
      {
        question_id: string;
        answer_text?: string | null;
        selected_options?: string[] | null;
        rating_value?: number | null;
        media_url?: string | null;
        number_value?: number | null;
      }
    >,
  ) => void;
}) {
  type AnswerData = {
    question_id: string;
    answer_text?: string | null;
    selected_options?: string[] | null;
    rating_value?: number | null;
    media_url?: string | null;
    number_value?: number | null;
  };

  // A number question left empty is submitted as nulls, not left out.
  const blank = (q: TaskQuestion): AnswerData =>
    q.question_type === "number"
      ? { question_id: q.id, answer_text: null, number_value: null }
      : { question_id: q.id };

  const [typed, setTyped] = useState<Record<string, AnswerData>>({});
  // Worked out from the questions on screen, because they can be read again
  // while the form is open: a new one starts blank, and one that is gone is not
  // submitted, since the database would refuse the whole form for it.
  const answers = Object.fromEntries(questions.map((q) => [q.id, typed[q.id] ?? blank(q)]));

  const { dict } = useLang();

  const update = (
    id: string,
    data: Partial<AnswerData>,
  ) => {
    setTyped((prev) => ({
      ...prev,
      [id]: { ...(prev[id] ?? answers[id]), ...data },
    }));
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">{dict.live.questions}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-5">
        {questions.map((q) => (
          <QuestionField
            key={q.id}
            question={q}
            value={answers[q.id]}
            storagePath={`${storagePath}/${q.id}`}
            onChange={(data) => update(q.id, data)}
            dict={dict}
          />
        ))}

        <div className="flex justify-end pt-2">
          <Button
            onClick={() => onSubmit(answers)}
            disabled={submitting}
          >
            {submitting ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                {dict.common.submitting}
              </>
            ) : (
              dict.live.submitAnswers
            )}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function QuestionField({
  question,
  value,
  storagePath,
  onChange,
  dict,
}: {
  dict: Dict;
  question: TaskQuestion;
  value: {
    question_id: string;
    answer_text?: string | null;
    selected_options?: string[] | null;
    rating_value?: number | null;
    media_url?: string | null;
    number_value?: number | null;
  };
  storagePath: string;
  onChange: (data: Partial<typeof value>) => void;
}) {
  const options = (question.options as string[]) ?? [];
  const isMedia =
    question.question_type === "audio" ||
    question.question_type === "video" ||
    question.question_type === "photo";

  return (
    <div className="space-y-2">
      <Label className="text-sm font-medium">{question.question_text}</Label>

      {question.question_type === "open" && (
        <Textarea
          placeholder={dict.live.yourAnswer}
          value={value.answer_text ?? ""}
          onChange={(e) => onChange({ answer_text: e.target.value })}
          rows={2}
        />
      )}

      {question.question_type === "single_choice" && (
        <RadioGroup
          value={value.selected_options?.[0] ?? ""}
          onValueChange={(v) => onChange({ selected_options: [v] })}
        >
          {options.map((opt) => (
            <div key={opt} className="flex items-center gap-2">
              <RadioGroupItem
                value={opt}
                id={`p-${question.id}-${opt}`}
              />
              <Label
                htmlFor={`p-${question.id}-${opt}`}
                className="font-normal"
              >
                {opt}
              </Label>
            </div>
          ))}
        </RadioGroup>
      )}

      {question.question_type === "multiple_choice" && (
        <div className="space-y-2">
          {options.map((opt) => {
            const selected = value.selected_options ?? [];
            const checked = selected.includes(opt);
            return (
              <div key={opt} className="flex items-center gap-2">
                <Checkbox
                  checked={checked}
                  onCheckedChange={(c) => {
                    const next = c
                      ? [...selected, opt]
                      : selected.filter((o) => o !== opt);
                    onChange({ selected_options: next });
                  }}
                  id={`p-${question.id}-${opt}`}
                />
                <Label
                  htmlFor={`p-${question.id}-${opt}`}
                  className="font-normal"
                >
                  {opt}
                </Label>
              </div>
            );
          })}
        </div>
      )}

      {question.question_type === "rating" && (
        <div className="flex flex-wrap items-center gap-2">
          {(() => {
            const min = question.rating_min ?? 1;
            const max = question.rating_max ?? 5;
            const buttons = [];
            for (let i = min; i <= max; i++) {
              buttons.push(
                <Button
                  key={i}
                  type="button"
                  variant={
                    value.rating_value === i ? "default" : "outline"
                  }
                  size="sm"
                  className="h-11 w-11"
                  aria-label={format(dict.live.ratingOf, { i, max })}
                  aria-pressed={value.rating_value === i}
                  onClick={() => onChange({ rating_value: i })}
                >
                  {i}
                </Button>,
              );
            }
            return buttons;
          })()}
        </div>
      )}

      {question.question_type === "number" && (
        <NumberAnswerField
          label={question.question_text}
          text={value.answer_text ?? ""}
          onChange={(text, number) =>
            onChange({ answer_text: text === "" ? null : text, number_value: number })
          }
        />
      )}

      {isMedia && (
        <MediaCapture
          type={question.question_type as "audio" | "video" | "photo"}
          value={value.media_url ?? null}
          onChange={(url) => onChange({ media_url: url })}
          storagePath={storagePath}
        />
      )}
    </div>
  );
}

// ── Interview questions form ──

function InterviewQuestionsForm({
  questions,
  existingAnswers,
  onSubmit,
  submitting,
}: {
  questions: { id: string; question_text: string; sort_order: number }[];
  existingAnswers: { id: string; question_id: string; answer_text: string | null }[];
  onSubmit: (answers: { question_id: string; answer_text: string }[]) => void;
  submitting: boolean;
}) {
  const [answers, setAnswers] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    for (const q of questions) {
      const existing = existingAnswers.find((a) => a.question_id === q.id);
      init[q.id] = existing?.answer_text ?? "";
    }
    return init;
  });
  const { dict } = useLang();

  const handleSubmit = () =>
    onSubmit(
      questions.flatMap((q) => {
        const answer_text = answers[q.id]?.trim();
        return answer_text ? [{ question_id: q.id, answer_text }] : [];
      }),
    );

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="text-center">
        <h2 className="text-xl font-bold">{dict.live.interviewTitle}</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {dict.live.interviewHint}
        </p>
      </div>

      <div className="space-y-3">
        {questions.map((q, i) => (
          <Card key={q.id}>
            <CardContent className="space-y-2 pt-4 pb-3">
              <Label className="text-sm font-medium">
                {i + 1}. {q.question_text}
              </Label>
              <Textarea
                placeholder={dict.live.yourAnswer}
                value={answers[q.id] ?? ""}
                onChange={(e) =>
                  setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))
                }
                rows={3}
              />
            </CardContent>
          </Card>
        ))}
      </div>

      <Button
        className="w-full"
        size="lg"
        disabled={submitting}
        onClick={handleSubmit}
      >
        {submitting ? (
          <>
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            {dict.common.submitting}
          </>
        ) : (
          dict.common.continue
        )}
      </Button>
    </div>
  );
}
