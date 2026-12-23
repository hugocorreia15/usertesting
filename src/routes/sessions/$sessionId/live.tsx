import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState, useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useSession, useUpdateTaskResult, useCreateErrorLog, useCreateHesitationLog, useDeleteErrorLog, useDeleteHesitationLog, useUpdateSession, useUpsertTaskQuestionAnswer, useResetTaskResult, useDuringTaskAnswers } from "@/hooks/use-sessions";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { participantStillAnswering } from "@/lib/session-gating";
import { setSessionContext } from "@/lib/monitoring";
import { useTemplate } from "@/hooks/use-templates";
import { useTimer } from "@/hooks/use-timer";
import { useLiveCounts } from "@/hooks/use-live-counts";
import { TaskNavigator } from "@/components/live/task-navigator";
import { TimerDisplay } from "@/components/live/timer-display";
import { ActionCounter } from "@/components/live/action-counter";
import { ErrorLogger } from "@/components/live/error-logger";
import { HesitationLogger } from "@/components/live/hesitation-logger";
import { SeqRating } from "@/components/live/seq-rating";
import { NoTimeDialog } from "@/components/live/no-time-dialog";
import { TaskQuestionsDialog, type TaskQuestionAnswerData } from "@/components/live/task-questions";
import { DuringAnswersPanel } from "@/components/live/during-answers-panel";
import { AutoEventsPanel } from "@/components/live/auto-events-panel";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Loader2, ClipboardCheck, CheckCircle2, Undo2 } from "lucide-react";
import { useModerationLog, useModerationLoggingStarted } from "@/hooks/use-moderation-events";
import { toast } from "sonner";
import type { CompletionStatus } from "@/lib/constants";

import { closingStepsComplete } from "@/lib/participant-live";
import { duringQuestions, afterQuestions } from "@/lib/answer-timing";
import { duringIdsOnClose, duringIdsOnSkip, fieldsNotOnScreen, runReset, saveAnswers, timeToSave } from "@/lib/live-decisions";
import { useAuth } from "@/hooks/use-auth";

export const Route = createFileRoute("/sessions/$sessionId/live")({
  component: LiveSessionPage,
});

type UndoEntry =
  | { kind: "action" }
  // In the order of the presses, not of the server's answers: `saved` gives the
  // id of the log once it is there, or null when it never got there.
  | { kind: "error" | "hesitation"; press: number; saved: Promise<string | null> };

function LiveSessionPage() {
  const { sessionId } = Route.useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data: session, isLoading } = useSession(sessionId);
  const { data: template } = useTemplate(session?.template_id);
  // A session shared by a colleague can be read here, but nothing recorded in
  // it would be kept: the database takes results only from who runs it.
  const { user } = useAuth();
  const mine = !!session && session.user_id === user?.id;

  const updateTaskResult = useUpdateTaskResult();
  const createErrorLog = useCreateErrorLog();
  const createHesitationLog = useCreateHesitationLog();
  const deleteErrorLog = useDeleteErrorLog();
  const deleteHesitationLog = useDeleteHesitationLog();
  const updateSession = useUpdateSession();
  const [currentTaskIndex, setCurrentTaskIndex] = useState(0);
  // Timer state survives tab reloads/crashes, keyed per session+task.
  const timer = useTimer(`avalux-live-timer-${sessionId}-${currentTaskIndex}`);
  const [undoStack, setUndoStack] = useState<UndoEntry[]>([]);
  const [showSeq, setShowSeq] = useState(false);
  const [showNoTime, setShowNoTime] = useState(false);
  const [showTaskQuestions, setShowTaskQuestions] = useState(false);
  const [pendingStatus, setPendingStatus] = useState<CompletionStatus | null>(null);
  const [waitingForSus, setWaitingForSus] = useState(false);
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [savingAnswers, setSavingAnswers] = useState(false);
  // While a result is on its way nothing more can be added to its task.
  const [savingResult, setSavingResult] = useState(false);
  const upsertTaskQuestionAnswer = useUpsertTaskQuestionAnswer({ waitForRead: false });
  const resetTaskResult = useResetTaskResult();
  // Corrections leave no trace in the results, so they are recorded as they
  // happen (migration 055). The marker says this visit was being recorded.
  const logModeration = useModerationLog(sessionId);
  useModerationLoggingStarted(sessionId, mine && session.status !== "completed");

  // Keyboard shortcuts dispatch through a ref so the listener is bound
  // once; the handler body is reassigned each render below (after the
  // logging handlers are defined).
  const shortcutHandler = useRef<(e: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => shortcutHandler.current(e);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Monitoring context: opaque ids only (no participant data)
  useEffect(() => {
    if (session) {
      setSessionContext({
        sessionId: session.id,
        templateId: session.template_id,
        role: "evaluator",
      });
    }
  }, [session]);

  // Resume at the evaluator's persisted task pointer (once, on load)
  const hasInitIndex = useRef(false);
  useEffect(() => {
    if (session && !hasInitIndex.current) {
      hasInitIndex.current = true;
      if (typeof session.current_task_index === "number") {
        setCurrentTaskIndex(session.current_task_index);
      }
    }
  }, [session]);

  // Auto-start session when observer opens live page
  const hasAutoStarted = useRef(false);
  useEffect(() => {
    if (session && mine && session.status === "planned" && !hasAutoStarted.current) {
      hasAutoStarted.current = true;
      updateSession.mutate({
        id: session.id,
        status: "in_progress",
        started_at: new Date().toISOString(),
      });
    }
  }, [session, mine, updateSession]);

  // Block advancing while the participant is still answering a prior
  // task's questions; poll so we notice the moment they finish.
  const blockedForParticipant = participantStillAnswering(session);

  useEffect(() => {
    if (!blockedForParticipant) return;
    const interval = setInterval(() => {
      qc.invalidateQueries({ queryKey: ["sessions", sessionId] });
    }, 3000);
    return () => clearInterval(interval);
  }, [blockedForParticipant, qc, sessionId]);

  const prevBlocked = useRef(false);
  useEffect(() => {
    if (blockedForParticipant && !prevBlocked.current) {
      toast.info(
        "Participant is answering the previous task's questions — please wait.",
      );
    } else if (!blockedForParticipant && prevBlocked.current) {
      toast.success("Participant is ready — you can continue to the next task.");
    }
    prevBlocked.current = blockedForParticipant;
  }, [blockedForParticipant]);

  // The participant has finished every closing step: the interview if the
  // template has one, SUS only if the template administers it, then the extra
  // instruments. This used to demand ten SUS answers on every template, so a
  // study without SUS left the evaluator waiting forever for a questionnaire
  // the participant was never shown, while the participant was already being
  // thanked. It now uses the participant's own rule, so the two cannot disagree.
  const susCompleted = closingStepsComplete({
    hasPendingTask: participantStillAnswering(session),
    instruments: template?.instruments,
    // Not the template's: that has only the versions in force, and a session
    // that answered an earlier one would be waited for.
    customInstruments: session?.templates?.custom_instruments,
    interviewQuestions: template?.template_questions ?? [],
    interviewAnswers: session?.interview_answers ?? [],
    susAnswerCount: session?.sus_answers?.length ?? 0,
    instrumentAnswers: session?.instrument_answers ?? [],
  });

  useEffect(() => {
    if (!waitingForSus || susCompleted) return;
    // Poll session every 3 seconds to detect SUS completion
    const interval = setInterval(() => {
      qc.invalidateQueries({ queryKey: ["sessions", sessionId] });
    }, 3000);
    return () => clearInterval(interval);
  }, [waitingForSus, susCompleted, qc, sessionId]);

  // When SUS is completed while waiting, navigate to session detail
  useEffect(() => {
    if (waitingForSus && susCompleted) {
      toast.success("Questionnaires completed! Session finished.");
      navigate({ to: "/sessions/$sessionId", params: { sessionId } });
    }
  }, [waitingForSus, susCompleted, navigate, sessionId]);

  const taskResults = session?.task_results?.sort(
    (a, b) => a.sort_order - b.sort_order,
  ) ?? [];
  const currentTaskResult = taskResults[currentTaskIndex];

  const shownTask = useRef<string | undefined>(undefined);
  shownTask.current = currentTaskResult?.id;

  const counts = useLiveCounts(currentTaskResult, `avalux-live-actions-${sessionId}-${currentTaskIndex}`);

  // A task that was closed before shows the time it was saved with, like its
  // counters, so stepping back and closing it again does not erase the time.
  const savedTime = Number(currentTaskResult?.time_seconds ?? 0);
  const restoreTime = timer.restore;
  useEffect(() => {
    if (savedTime > 0) restoreTime(savedTime);
  }, [currentTaskResult?.id, savedTime, restoreTime]);

  // Fields shown on the participant's tablet only exist in join-code sessions.
  const fields = duringQuestions(currentTaskResult?.template_tasks?.task_questions);
  const showDuringPanel = !!session?.join_code && fields.length > 0;
  // Not on the "All Tasks Completed" screen: nobody is watching the panel.
  const { data: duringAnswers, isError: duringFailed } = useDuringTaskAnswers(
    currentTaskResult?.id,
    showDuringPanel && !waitingForSus,
  );

  if (isLoading || !session || !template || !user) {
    return <p className="p-6 text-muted-foreground">Loading session...</p>;
  }

  if (!mine) {
    return (
      <div className="mx-auto max-w-md p-4 pt-20">
        <Card>
          <CardContent className="space-y-4 text-center">
            <h1 className="text-xl font-bold">Only {session.evaluator_name || "its evaluator"} can run this session</h1>
            <p className="text-sm text-muted-foreground">
              Nothing you record here would be saved. You can follow it while it runs, and add notes.
            </p>
            <Button asChild>
              <Link to="/sessions/$sessionId/observe" params={{ sessionId }}>
                Observe
              </Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  // Without a join code nobody has the questionnaires open on another screen:
  // the evaluator fills them in, and this page used to wait for them for ever.
  if (waitingForSus && !susCompleted && !session.join_code) {
    return (
      <div className="mx-auto max-w-md p-4 pt-20">
        <Card>
          <CardContent className="flex flex-col items-center gap-5 pt-8 pb-8">
            <ClipboardCheck className="h-14 w-14 text-primary" />
            <div className="text-center space-y-2">
              <h2 className="text-xl font-bold">All Tasks Completed</h2>
              <p className="text-sm text-muted-foreground">
                The closing questions are still blank. Ask them now and write the answers down, or come
                back to them later through Edit Data.
              </p>
            </div>
            <div className="flex flex-wrap justify-center gap-2">
              <Button asChild>
                <Link to="/sessions/$sessionId/edit" params={{ sessionId }}>
                  Enter the answers
                </Link>
              </Button>
              <Button asChild variant="outline">
                <Link to="/sessions/$sessionId" params={{ sessionId }}>
                  Later
                </Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  // Show waiting screen after all tasks are done
  if (waitingForSus && !susCompleted) {
    return (
      <div className="mx-auto max-w-md p-4 pt-20">
        <Card>
          <CardContent className="flex flex-col items-center gap-5 pt-8 pb-8">
            <ClipboardCheck className="h-14 w-14 text-primary" />
            <div className="text-center space-y-2">
              <h2 className="text-xl font-bold">All Tasks Completed</h2>
              <p className="text-sm text-muted-foreground">
                Waiting for the participant to complete the questionnaires...
              </p>
            </div>
            <div className="flex items-center gap-2 text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span className="text-sm">Listening for responses</span>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                toast.success("Session completed!");
                navigate({ to: "/sessions/$sessionId", params: { sessionId } });
              }}
            >
              Skip waiting
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const handleComplete = (status: CompletionStatus) => {
    if (blockedForParticipant || savingResult) return;
    timer.pause();
    setPendingStatus(status);
    // A clock that was never started is a slip far more often than a fact, and
    // a zero in the results looks like a measurement.
    if (timer.seconds > 0) setShowSeq(true);
    else setShowNoTime(true);
  };

  // The outcome was pressed by mistake: the task goes on, and so does its
  // clock, as if the button had never been touched.
  const handleBackToTask = () => {
    if (savingResult) return;
    setShowSeq(false);
    setShowNoTime(false);
    setPendingStatus(null);
    timer.undoPause();
  };

  // False when it could not be saved: the task stays on screen as it was.
  const saveResult = async (result: Parameters<typeof updateTaskResult.mutateAsync>[0]) => {
    setSavingResult(true);
    try {
      await updateTaskResult.mutateAsync(result);
      return true;
    } catch {
      toast.error("The result was not saved. Try again.");
      return false;
    } finally {
      setSavingResult(false);
    }
  };

  const handleSkip = async () => {
    if (blockedForParticipant || savingResult) return;
    timer.pause();
    if (currentTaskResult) {
      const saved = await saveResult({
        id: currentTaskResult.id,
        completion_status: "skipped",
        time_seconds: timeToSave(timer.seconds),
        action_count: counts.actionCount,
        // The log keeps what happened before the skip, so its row says the same.
        error_count: counts.errorTotal,
        hesitation_count: counts.hesitationCount,
        // A skipped task has no list, also one left by an earlier close.
        during_question_ids: duringIdsOnSkip(showDuringPanel),
      });
      if (!saved) {
        timer.undoPause();
        return;
      }
    }
    advanceToNext();
  };

  const handleSeqSelect = async (rating: number) => {
    if (savingResult) return;
    if (currentTaskResult && pendingStatus) {
      const saved = await saveResult({
        id: currentTaskResult.id,
        completion_status: pendingStatus,
        time_seconds: timeToSave(timer.seconds),
        action_count: counts.actionCount,
        error_count: counts.errorTotal,
        hesitation_count: counts.hesitationCount,
        seq_rating: rating,
        // Which fields were on screen, so a blank can be told from a field
        // nobody was asked. A second close keeps the first one's list.
        during_question_ids: duringIdsOnClose(
          showDuringPanel,
          fields.map((q) => q.id),
          currentTaskResult.during_question_ids,
        ),
      });
      // The question stays open until then, so the same press can be tried again.
      if (!saved) return;
    }
    setShowSeq(false);
    // If session has a join_code, participant answers questions on their side
    if (session.join_code) {
      advanceToNext();
      return;
    }
    // Otherwise (direct mode), show task questions to the observer
    const taskQuestions = currentTaskResult?.template_tasks?.task_questions;
    if (duringQuestions(taskQuestions).length + afterQuestions(taskQuestions).length > 0) {
      setShowTaskQuestions(true);
    } else {
      advanceToNext();
    }
  };

  const handleTaskQuestionsSubmit = async (answers: TaskQuestionAnswerData[]) => {
    if (savingAnswers) return;
    setSavingAnswers(true);
    // Stay on the form until everything is saved, so nothing typed is lost.
    const saved = currentTaskResult
      ? await saveAnswers(
          answers,
          (answer) =>
            upsertTaskQuestionAnswer.mutateAsync({ task_result_id: currentTaskResult.id, ...answer }),
          toast,
        )
      : true;
    setSavingAnswers(false);
    if (!saved) return;
    setShowTaskQuestions(false);
    advanceToNext();
  };

  const advanceToNext = () => {
    counts.saved();
    const nextIndex = currentTaskIndex + 1;
    if (nextIndex >= taskResults.length) {
      // All tasks done — mark completed, wait for participant SUS
      updateSession.mutate({
        id: sessionId,
        status: "completed",
        // Going through a finished session again does not change when it ended.
        completed_at: session.completed_at ?? new Date().toISOString(),
      });
      setWaitingForSus(true);
      return;
    }
    setCurrentTaskIndex(nextIndex);
    updateSession.mutate({ id: sessionId, current_task_index: nextIndex });
    leaveTask({ finished: true });
  };

  // What belongs to the task on screen and not to the next one. Its counters
  // need nothing here: they follow the task (useLiveCounts). Its clock does the
  // same when the task is left unfinished; a finished one has its time saved.
  const leaveTask = ({ finished }: { finished: boolean }) => {
    setUndoStack([]);
    setPendingStatus(null);
    setShowSeq(false);
    setShowNoTime(false);
    setShowTaskQuestions(false);
    if (finished) timer.reset();
    else timer.pause();
  };

  // Go back one task. It shows what was saved for it, and closing it again
  // saves the same unless something changed; Reset Task starts it afresh. The
  // task left behind keeps its clock, stopped, beside the counts it keeps: a
  // clock back at zero under them would look like a whole measurement.
  const handlePrevious = () => {
    if (savingResult) return;
    const prevIndex = Math.max(0, currentTaskIndex - 1);
    if (prevIndex === currentTaskIndex) return;
    logModeration("step_back", {
      taskId: currentTaskResult?.task_id ?? null,
      taskIndex: currentTaskIndex,
      timerSeconds: timer.seconds,
    });
    setCurrentTaskIndex(prevIndex);
    updateSession.mutate({ id: sessionId, current_task_index: prevIndex });
    leaveTask({ finished: false });
  };

  // Wipe the current task back to unattempted (metrics, answers, logs).
  const handleReset = async () => {
    // Recorded before the reset, while the timer still shows how far in it was.
    logModeration("task_reset", {
      taskId: currentTaskResult?.task_id ?? null,
      taskIndex: currentTaskIndex,
      timerSeconds: timer.seconds,
    });
    // On failure the counters stay: part of the task may still be in the database.
    if (currentTaskResult && !(await runReset(() => resetTaskResult.mutateAsync(currentTaskResult.id), toast))) {
      return;
    }
    counts.clear();
    leaveTask({ finished: true });
    toast.success("Task reset");
  };

  const handleAction = () => {
    if (savingResult) return;
    counts.addAction(1);
    setUndoStack((s) => [...s, { kind: "action" }]);
  };

  /** Counts now, and remembers the press so that it can be undone at once. */
  const keepPress = (
    kind: "error" | "hesitation",
    press: number,
    log: Promise<{ id: string }>,
  ) => {
    const saved = log.then(
      ({ id }) => {
        counts.logged(press, id);
        return id;
      },
      () => {
        toast.error(`Failed to log ${kind}`);
        return null;
      },
    );
    setUndoStack((s) => [...s, { kind, press, saved }]);
  };

  const handleLogError = (errorTypeId: string) => {
    if (savingResult || !currentTaskResult) return;
    keepPress(
      "error",
      counts.addError(errorTypeId),
      createErrorLog.mutateAsync({
        task_result_id: currentTaskResult.id,
        error_type_id: errorTypeId,
        timestamp_seconds: parseFloat(timer.seconds.toFixed(1)),
        description: null,
      }),
    );
  };

  const handleLogHesitation = () => {
    if (savingResult || !currentTaskResult) return;
    keepPress(
      "hesitation",
      counts.addHesitation(),
      createHesitationLog.mutateAsync({
        task_result_id: currentTaskResult.id,
        timestamp_seconds: parseFloat(timer.seconds.toFixed(1)),
        note: null,
      }),
    );
  };

  const handleUndo = async () => {
    const entry = undoStack[undoStack.length - 1];
    if (!entry || savingResult) return;
    setUndoStack((s) => s.slice(0, -1));
    logModeration(
      entry.kind === "action" ? "undo_action" : entry.kind === "error" ? "undo_error" : "undo_hesitation",
      { taskId: currentTaskResult?.task_id ?? null, taskIndex: currentTaskIndex, timerSeconds: timer.seconds },
    );
    if (entry.kind === "action") {
      counts.addAction(-1);
      toast.info("Action undone");
      return;
    }
    counts.undo(entry.press);
    toast.info(entry.kind === "error" ? "Error undone" : "Hesitation undone");
    const task = currentTaskResult?.id;
    const logId = await entry.saved;
    if (logId === null) return;
    try {
      await (entry.kind === "error" ? deleteErrorLog : deleteHesitationLog).mutateAsync(logId);
    } catch {
      // Still in the log, so it counts again and can be undone again.
      counts.redo(entry.press);
      if (shownTask.current === task) setUndoStack((s) => [...s, entry]);
      toast.error("It was not undone. Try again.");
    }
  };

  const currentTask = currentTaskResult?.template_tasks;
  const errorTypes = template?.template_error_types ?? [];

  // Cockpit shortcuts: logging must not require looking away from the
  // participant. Disabled while typing or while any dialog is open.
  const shortcutsActive =
    !showSeq && !showNoTime && !showTaskQuestions && !showResetConfirm && !waitingForSus && !savingResult;
  shortcutHandler.current = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target as HTMLElement | null;
    if (
      t &&
      (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)
    )
      return;
    if (!shortcutsActive) return;

    const key = e.key.toLowerCase();
    if (key === "a") {
      handleAction();
    } else if (key === "h") {
      handleLogHesitation();
    } else if (key === "z" || key === "u") {
      handleUndo();
    } else if (/^[1-9]$/.test(key)) {
      const et = errorTypes[parseInt(key, 10) - 1];
      if (et) handleLogError(et.id);
    } else {
      return;
    }
    e.preventDefault();
  };

  return (
    <div className="mx-auto max-w-4xl space-y-4 p-4">
      <div className={showDuringPanel ? "grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]" : undefined}>
        <TaskNavigator
          tasks={taskResults.map((tr) => tr.template_tasks)}
          currentIndex={currentTaskIndex}
          onComplete={handleComplete}
          onSkip={handleSkip}
          onPrevious={handlePrevious}
          onReset={() => setShowResetConfirm(true)}
          blocked={blockedForParticipant}
        />
        {showDuringPanel && (
          <DuringAnswersPanel
            questions={fields}
            answers={duringAnswers}
            failed={duringFailed}
            notOnScreen={fieldsNotOnScreen(blockedForParticipant, currentTaskResult?.completion_status)}
          />
        )}
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="flex items-center justify-center rounded-xl border bg-card p-6 shadow-sm">
          <TimerDisplay
            seconds={timer.seconds}
            isRunning={timer.isRunning}
            onStart={timer.start}
            onPause={timer.pause}
            onReset={() => {
              logModeration("timer_reset", {
                taskId: currentTaskResult?.task_id ?? null,
                taskIndex: currentTaskIndex,
                timerSeconds: timer.seconds,
              });
              timer.reset();
            }}
          />
        </div>

        <ActionCounter
          count={counts.actionCount}
          optimalActions={currentTask?.optimal_actions ?? null}
          onIncrement={handleAction}
          onDecrement={() => counts.addAction(-1)}
        />
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {/* Keyed by task, so that moving to a task that already has marks does
            not flash as if one had just been logged. */}
        <ErrorLogger
          key={`errors-${currentTaskIndex}`}
          errorTypes={template.template_error_types}
          errorCounts={counts.errorCounts}
          onLogError={handleLogError}
        />
        <HesitationLogger
          key={`hesitations-${currentTaskIndex}`}
          count={counts.hesitationCount}
          onLog={handleLogHesitation}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-dashed bg-card px-3 py-2">
        <p className="text-xs text-muted-foreground">
          Shortcuts: <kbd className="rounded border px-1">A</kbd> action ·{" "}
          <kbd className="rounded border px-1">1</kbd>–
          <kbd className="rounded border px-1">9</kbd> errors ·{" "}
          <kbd className="rounded border px-1">H</kbd> hesitation ·{" "}
          <kbd className="rounded border px-1">Z</kbd> undo
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={undoStack.length === 0}
          onClick={handleUndo}
        >
          <Undo2 className="mr-1 h-4 w-4" />
          Undo last{" "}
          {undoStack.length > 0 ? undoStack[undoStack.length - 1].kind : "event"}
        </Button>
      </div>

      <AutoEventsPanel
        sessionId={sessionId}
        joinCode={session.join_code}
        evaluatorActionTotal={
          // The task on screen counts once: with what shows now, not with what was saved.
          taskResults.reduce((sum, tr, i) => sum + (i === currentTaskIndex ? 0 : tr.action_count ?? 0), 0) +
          counts.actionCount
        }
      />

      <ConfirmDialog
        open={showResetConfirm}
        onOpenChange={setShowResetConfirm}
        title="Reset this task?"
        description="This permanently clears the timer, action/error/hesitation counts, SEQ rating and any answers for this task. This cannot be undone."
        confirmLabel="Reset Task"
        onConfirm={handleReset}
      />

      <NoTimeDialog
        open={showNoTime}
        onBack={handleBackToTask}
        onWithoutTime={() => {
          setShowNoTime(false);
          setShowSeq(true);
        }}
      />
      <SeqRating open={showSeq} saving={savingResult} onSelect={handleSeqSelect} onBack={handleBackToTask} />
      <TaskQuestionsDialog
        open={showTaskQuestions}
        questions={currentTaskResult?.template_tasks?.task_questions ?? []}
        storagePath={`${session.user_id}/${sessionId}/${currentTaskResult?.id}`}
        taskResultId={currentTaskResult?.id ?? ""}
        saving={savingAnswers}
        onSubmit={handleTaskQuestionsSubmit}
      />
    </div>
  );
}
