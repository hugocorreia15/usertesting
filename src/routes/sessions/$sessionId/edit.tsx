import { createFileRoute } from "@tanstack/react-router";
import { createContext, useContext, useEffect, useId, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { PageWrapper } from "@/components/layout/page-wrapper";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { Checkbox } from "@/components/ui/checkbox";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  useSessionToEdit,
  useUpdateTaskResult,
  useUpdateInterviewAnswer,
  useUpdateSession,
  useUpsertSusAnswer,
  useUpsertTaskQuestionAnswer,
} from "@/hooks/use-sessions";
import { COMPLETION_STATUS, SEQ_SCALE } from "@/lib/constants";
import { SUS_QUESTIONS } from "@/lib/sus";
import { fieldsToCorrect } from "@/lib/answer-state";
import { NumberAnswerEditor } from "@/components/sessions/number-answer-editor";
import { useSavedChoice, useSavedText } from "@/hooks/use-saved-text";
import { useUnsavedChanges } from "@/hooks/use-unsaved-changes";
import { toast } from "sonner";
import { ChevronDown, ChevronRight, Save } from "lucide-react";
import { MediaCapture } from "@/components/live/media-capture";
import type { InstrumentAnswer, TaskQuestion, TaskQuestionAnswer } from "@/types";
import { participantName } from "@/lib/participant-name";
import { useSubmitInstrumentAnswers } from "@/hooks/use-participant-sessions";
import { InstrumentForm } from "@/components/live/instrument-form";
import { formKey } from "@/components/participant/closing-questionnaires";
import { customIdOf } from "@/lib/custom-instruments";
import { INSTRUMENT_KEYS, type InstrumentDef } from "@/lib/instruments";
import { administeredDefs, defAnswered, submitFailure, type SubmitFailure } from "@/lib/questionnaires";

export const Route = createFileRoute("/sessions/$sessionId/edit")({
  component: SessionEditPage,
});

/** Each part of the page says here whether it holds something that is not saved. */
const Unsaved = createContext<(part: string, unsaved: boolean) => void>(() => {});

function useTellUnsaved(unsaved: boolean) {
  const tell = useContext(Unsaved);
  const part = useId();
  useEffect(() => {
    tell(part, unsaved);
    return () => tell(part, false);
  }, [tell, part, unsaved]);
}

function SessionEditPage() {
  const { sessionId } = Route.useParams();
  const { data: session, isLoading } = useSessionToEdit(sessionId);
  const updateTaskResult = useUpdateTaskResult({ networkMode: "always" });
  const updateInterviewAnswer = useUpdateInterviewAnswer({ networkMode: "always" });
  const updateSession = useUpdateSession();
  const upsertSusAnswer = useUpsertSusAnswer({ networkMode: "always" });
  const upsertTaskQuestionAnswer = useUpsertTaskQuestionAnswer();

  const submitInstrument = useSubmitInstrumentAnswers();
  // Questionnaires the evaluator chose to fill in for the participant, by the
  // key of their first version.
  const [byHand, setByHand] = useState<string[]>([]);
  // What was chosen in each form, by the same key. Kept here and not in the
  // form, which is gone once the session read again no longer asks for it.
  const [chosen, setChosen] = useState<Record<string, Chosen>>({});
  // Sent from this page, or on the way: nothing chosen in them is lost.
  const [sent, setSent] = useState<string[]>([]);
  const qc = useQueryClient();

  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState(false);
  const [unsavedParts, setUnsavedParts] = useState<ReadonlySet<string>>(new Set());
  const tellUnsaved = useMemo(
    () => (part: string, unsaved: boolean) =>
      setUnsavedParts((parts) => {
        if (parts.has(part) === unsaved) return parts;
        const next = new Set(parts);
        if (unsaved) next.add(part);
        else next.delete(part);
        return next;
      }),
    [],
  );
  const unsentAnswers = Object.entries(chosen).some(
    ([key, { def, values }]) =>
      !sent.includes(key) &&
      Object.keys(values).length > 0 &&
      !defAnswered(def, session?.instrument_answers ?? []),
  );
  const leaving = useUnsavedChanges(unsavedParts.size > 0 || unsentAnswers);

  if (isLoading) return <p className="p-6 text-muted-foreground">Loading...</p>;
  if (!session) return <p className="p-6 text-muted-foreground">Session not found.</p>;

  const taskResults = session.task_results?.sort(
    (a, b) => a.sort_order - b.sort_order,
  ) ?? [];

  // From every version of the own ones: a session that answered an earlier
  // version is not asked the new one.
  const answerRows = session.instrument_answers ?? [];
  const asked = administeredDefs(session.templates.instruments, session.templates.custom_instruments)
    // NASA-TLX, then UEQ-S, whatever the template's order; then the own ones in theirs.
    .sort((a, b) => standardRank(a) - standardRank(b))
    .map((def) => ({ def, key: firstKey(def), lost: null as string | null }));
  const questionnaires = asked.filter(({ def }) => !defAnswered(def, answerRows));
  const askedKeys = questionnaires.map((q) => q.key);
  for (const [key, { def, values, before }] of Object.entries(chosen)) {
    if (askedKeys.includes(key) || sent.includes(key)) continue;
    const lost = whyLost(def, values, answerRows, asked.some((q) => q.key === key));
    if (!lost) continue;
    const place = Math.max(-1, ...questionnaires.map((q, i) => (before.includes(q.key) ? i : -1))) + 1;
    questionnaires.splice(place, 0, { def, key, lost });
  }

  const submitAnswers = async (
    def: InstrumentDef,
    key: string,
    answers: { item_number: number; score: number }[],
  ) => {
    setSent((keys) => [...keys, key]);
    try {
      await submitInstrument.mutateAsync({
        session_id: sessionId,
        instrument: def.key,
        revision: def.revision,
        answers,
      });
      toast.success("Answers saved");
    } catch (e) {
      // This attempt only: an earlier one may have been saved.
      setSent((keys) => keys.filter((_, i) => i !== keys.indexOf(key)));
      // Only an own questionnaire can be changed or removed.
      const failure = customIdOf(def.key) ? submitFailure(e) : "failed";
      toast.error(NOT_SAVED[failure]);
      if (failure === "changed" || failure === "gone") {
        void qc.invalidateQueries({ queryKey: ["sessions", sessionId] });
      }
    }
  };

  const toggle = (id: string) =>
    setExpanded((e) => ({ ...e, [id]: !e[id] }));

  const handleSaveTask = async (
    trId: string,
    updates: {
      completion_status?: string;
      time_seconds?: number | null;
      action_count?: number | null;
      seq_rating?: number | null;
      notes?: string;
    },
  ) => {
    try {
      await updateTaskResult.mutateAsync({ id: trId, ...updates } as any);
      toast.success("Task result saved");
    } catch (error) {
      toast.error("Failed to save");
      // So that the task still counts as unsaved.
      throw error;
    }
  };

  const handleComplete = async () => {
    setSaving(true);
    try {
      await updateSession.mutateAsync({
        id: sessionId,
        status: "completed",
        completed_at: session.completed_at ?? new Date().toISOString(),
      });
      toast.success("Session marked as completed");
    } catch {
      toast.error("Failed to update session");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Unsaved.Provider value={tellUnsaved}>
      {leaving}
      <PageWrapper help="sessions"
        title="Edit Session Data"
        description={`${session.templates.name} — ${participantName(session)}`}
        actions={
          // Nothing left to mark once it is finished, and marking it again used
          // to replace the time at which it ended.
          session.status !== "completed" && (
            <Button onClick={handleComplete} disabled={saving}>
              <Save className="mr-2 h-4 w-4" />
              Mark Completed
            </Button>
          )
        }
      >
        <div className="space-y-3">
          {taskResults.map((tr, i) => (
            <TaskResultEditor
              key={tr.id}
              index={i}
              ownerUserId={session.user_id}
              taskResult={tr}
              expanded={!!expanded[tr.id]}
              onToggle={() => toggle(tr.id)}
              onSave={(updates) => handleSaveTask(tr.id, updates)}
              onSaveQuestionAnswer={(questionId, data) =>
                upsertTaskQuestionAnswer.mutateAsync({
                  task_result_id: tr.id,
                  question_id: questionId,
                  ...data,
                })
              }
            />
          ))}
        </div>

        {session.interview_answers.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle>Interview Answers</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {session.interview_answers.map((a, i) => (
                <InterviewAnswerEditor
                  key={a.id}
                  index={i}
                  answer={a}
                  onSave={(text) =>
                    updateInterviewAnswer.mutateAsync({
                      id: a.id,
                      answer_text: text,
                    })
                  }
                />
              ))}
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader>
            <CardTitle>SUS Questionnaire</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {SUS_QUESTIONS.map((question, i) => {
              const qNum = i + 1;
              const existing = session.sus_answers?.find(
                (a) => a.question_number === qNum,
              );
              return (
                <SusAnswerEditor
                  key={qNum}
                  questionNumber={qNum}
                  questionText={question}
                  currentScore={existing?.score ?? null}
                  onSave={(score) =>
                    upsertSusAnswer.mutateAsync({
                      session_id: sessionId,
                      question_number: qNum,
                      score,
                    })
                  }
                />
              );
            })}
          </CardContent>
        </Card>

        {questionnaires.map(({ def, key, lost }) => (
          <section key={key} className="rounded-xl border bg-card p-4 md:p-6">
            {/* With a join code the participant answers on their own screen, also
                after the last task has closed the session, and only the first
                answers are kept. So filling it in here is a choice, not an offer. */}
            {lost ? (
              <div role="alert" className="space-y-1 break-words text-sm">
                <p lang={def.textLang} className="font-medium">
                  {def.name}
                </p>
                <p>{lost}</p>
              </div>
            ) : session.join_code && !byHand.includes(key) ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="min-w-0 break-words text-sm">
                  <b lang={def.textLang}>{def.name}</b> has no answers yet. The participant can still give them on
                  their own screen.
                </p>
                <Button variant="outline" size="sm" onClick={() => setByHand((keys) => [...keys, key])}>
                  Enter them here instead
                </Button>
              </div>
            ) : (
              <EnterAnswers
                def={def}
                submitting={submitInstrument.isPending}
                onSubmit={(answers) => submitAnswers(def, key, answers)}
                onValuesChange={(values) =>
                  setChosen((all) => ({
                    ...all,
                    [key]: { def, values, before: askedKeys.slice(0, askedKeys.indexOf(key)) },
                  }))
                }
              />
            )}
          </section>
        ))}
      </PageWrapper>
    </Unsaved.Provider>
  );
}

const NOT_SAVED_TEXT = "The answer was not saved. Your text is still in the field: try again.";
const NOT_SAVED_CHOICE = "The answer was not saved, so the earlier one is back. Try again.";
const choiceNotSaved = () => toast.error(NOT_SAVED_CHOICE);
const ANSWERED_MEANWHILE = "Not saved. Reload the page: the participant may have answered meanwhile.";
const NOT_SAVED: Record<SubmitFailure, string> = {
  "already-answered": ANSWERED_MEANWHILE,
  failed: ANSWERED_MEANWHILE,
  changed:
    "Not saved. This questionnaire was changed while you had it open. Enter the answers again.",
  gone: "Not saved. This questionnaire was removed from the template, so it takes no more answers.",
};

/** The same for every version of a questionnaire, so that a new one takes the old one's place. */
const firstKey = (def: InstrumentDef): string => def.earlierKeys?.slice(-1)[0] ?? def.key;

/** Where a questionnaire stands among the standard ones; an own one after them all. */
const standardRank = (def: InstrumentDef): number => {
  const at = INSTRUMENT_KEYS.findIndex((key) => key === def.key);
  return at < 0 ? INSTRUMENT_KEYS.length : at;
};

/** What the evaluator chose in a form and has not sent. */
interface Chosen {
  /** The questionnaire as it was when they chose. */
  def: InstrumentDef;
  values: Record<number, number>;
  /** The keys of the questionnaires above it, to put a line in its place. */
  before: string[];
}

/**
 * What to say of answers chosen in a form that is no longer there, or null when
 * there is nothing to say. `stillAsked`: the template has the questionnaire, so
 * the form went because the session has answers, to this version or a later one.
 */
function whyLost(
  def: InstrumentDef,
  values: Record<number, number>,
  rows: readonly InstrumentAnswer[],
  stillAsked: boolean,
): string | null {
  const stored = new Map(rows.filter((r) => r.instrument === def.key).map((r) => [r.item_number, r.score]));
  // They were saved, and only the reply to it was lost.
  if (Object.entries(values).every(([item, score]) => stored.get(Number(item)) === score)) return null;
  if (stillAsked || defAnswered(def, rows)) {
    return "The participant has answered this questionnaire. The answers you chose here were not saved.";
  }
  return customIdOf(def.key)
    ? "This questionnaire was removed from the template. The answers you chose were not saved."
    : null;
}

/**
 * A questionnaire's form. Saving anything on the page reads the session again,
 * and with it the wording. Answers chosen under other words are dropped, and the
 * evaluator is told, because the database would take them for the new ones.
 */
function EnterAnswers({
  def,
  submitting,
  onSubmit,
  onValuesChange,
}: {
  def: InstrumentDef;
  submitting: boolean;
  onSubmit: (answers: { item_number: number; score: number }[]) => void;
  onValuesChange: (values: Record<number, number>) => void;
}) {
  const wording = formKey(def);
  /** The wording the last answer was chosen under. */
  const [answeredUnder, setAnsweredUnder] = useState<string | null>(null);

  return (
    <>
      {answeredUnder !== null && answeredUnder !== wording && (
        <p role="alert" className="mx-auto mb-4 max-w-2xl text-sm font-medium">
          This questionnaire was changed while you had it open. Enter the answers again.
        </p>
      )}
      <InstrumentForm
        key={wording}
        def={def}
        submitting={submitting}
        onSubmit={onSubmit}
        onValuesChange={(values) => {
          setAnsweredUnder(wording);
          onValuesChange(values);
        }}
      />
    </>
  );
}

function TaskResultEditor({
  index,
  ownerUserId,
  taskResult,
  expanded,
  onToggle,
  onSave,
  onSaveQuestionAnswer,
}: {
  index: number;
  ownerUserId: string | null;
  taskResult: any;
  expanded: boolean;
  onToggle: () => void;
  onSave: (updates: any) => Promise<void>;
  onSaveQuestionAnswer: (
    questionId: string,
    data: {
      answer_text?: string | null;
      selected_options?: string[] | null;
      rating_value?: number | null;
      media_url?: string | null;
      number_value?: number | null;
      not_understood?: boolean;
      corrected_at?: string | null;
    },
  ) => Promise<void>;
}) {
  const [status, setStatus] = useState(taskResult.completion_status || "");
  const [time, setTime] = useState(
    taskResult.time_seconds?.toString() ?? "",
  );
  const [actions, setActions] = useState(
    taskResult.action_count?.toString() ?? "",
  );
  const [seq, setSeq] = useState(taskResult.seq_rating?.toString() ?? "");
  const [notes, setNotes] = useState(taskResult.notes ?? "");

  // Folded, the fields are hidden and not taken away: one may hold a text that
  // could not be saved.
  const [opened, setOpened] = useState(expanded);
  if (expanded && !opened) setOpened(true);

  const fields = JSON.stringify([status, time, actions, seq, notes]);
  // What was stored when the page opened, and then what the last save sent.
  const [savedFields, setSavedFields] = useState(fields);
  useTellUnsaved(fields !== savedFields);
  const tellNumber = useContext(Unsaved);

  const taskQuestions: TaskQuestion[] = taskResult.template_tasks?.task_questions ?? [];
  const questionAnswers: TaskQuestionAnswer[] = taskResult.task_question_answers ?? [];
  // The during-task fields to correct, answered or not: a blank has no row, and
  // a task with no stored list offers its active ones, so a field can be filled
  // in however the task ended.
  const duringRows = fieldsToCorrect(taskResult);
  const atEnd = [...taskQuestions]
    .filter((q) => q.answer_timing !== "during")
    .sort((a, b) => a.sort_order - b.sort_order);

  return (
    <Card>
      <div
        className="flex cursor-pointer items-center gap-3 p-4"
        onClick={onToggle}
      >
        {expanded ? (
          <ChevronDown className="h-4 w-4" />
        ) : (
          <ChevronRight className="h-4 w-4" />
        )}
        <span className="font-medium">
          {index + 1}. {taskResult.template_tasks.name}
        </span>
        {status && (
          <span className="ml-auto text-sm capitalize text-muted-foreground">
            {status}
          </span>
        )}
      </div>
      {opened && (
        <CardContent hidden={!expanded} className="space-y-4 border-t pt-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-2">
              <Label>Status</Label>
              <Select value={status} onValueChange={setStatus}>
                <SelectTrigger>
                  <SelectValue placeholder="Select" />
                </SelectTrigger>
                <SelectContent>
                  {COMPLETION_STATUS.map((s) => (
                    <SelectItem key={s} value={s} className="capitalize">
                      {s}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Time (seconds)</Label>
              <Input
                type="number"
                value={time}
                onChange={(e) => setTime(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label>Actions</Label>
              <Input
                type="number"
                value={actions}
                onChange={(e) => setActions(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label>SEQ (1-7)</Label>
              <Select value={seq} onValueChange={setSeq}>
                <SelectTrigger>
                  <SelectValue placeholder="—" />
                </SelectTrigger>
                <SelectContent>
                  {SEQ_SCALE.map((n) => (
                    <SelectItem key={n} value={n.toString()}>
                      {n}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-2">
            <Label>Notes</Label>
            <Textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
            />
          </div>

          {(duringRows.length > 0 || atEnd.length > 0) && (
            <div className="space-y-3 border-t pt-4">
              {duringRows.length > 0 && (
                <>
                  <Label className="text-sm font-semibold">During the task</Label>
                  {duringRows.map(({ question: q, answer }) => (
                    <NumberAnswerEditor
                      key={q.id}
                      question={q}
                      existing={answer ?? undefined}
                      allowNotUnderstood
                      onSave={(data) => onSaveQuestionAnswer(q.id, data)}
                      onUnsaved={tellNumber}
                    />
                  ))}
                </>
              )}
              {duringRows.length > 0 && atEnd.length > 0 && (
                <Label className="text-sm font-semibold">At the end</Label>
              )}
              {duringRows.length === 0 && atEnd.length > 0 && (
                <Label className="text-sm font-semibold">Task Questions</Label>
              )}
              {atEnd.map((q) => (
                <EditableQuestionAnswer
                  key={q.id}
                  question={q}
                  existing={questionAnswers.find((a) => a.question_id === q.id)}
                  storagePath={`${ownerUserId}/${taskResult.session_id}/${taskResult.id}/${q.id}`}
                  onSave={(data) => onSaveQuestionAnswer(q.id, data)}
                />
              ))}
            </div>
          )}

          <div className="flex justify-end">
            <Button
              size="sm"
              onClick={() =>
                onSave({
                  completion_status: status || null,
                  time_seconds: time ? parseFloat(time) : null,
                  action_count: actions ? parseInt(actions) : null,
                  seq_rating: seq ? parseInt(seq) : null,
                  notes: notes || null,
                }).then(
                  () => setSavedFields(fields),
                  () => {},
                )
              }
            >
              Save Task
            </Button>
          </div>
        </CardContent>
      )}
    </Card>
  );
}

function EditableQuestionAnswer({
  question,
  existing,
  storagePath,
  onSave,
}: {
  question: TaskQuestion;
  existing?: TaskQuestionAnswer;
  storagePath: string;
  onSave: (data: {
    answer_text?: string | null;
    selected_options?: string[] | null;
    rating_value?: number | null;
    media_url?: string | null;
    number_value?: number | null;
    not_understood?: boolean;
    corrected_at?: string | null;
  }) => Promise<void>;
}) {
  const { text, setText, leave, unsaved } = useSavedText(
    existing?.answer_text ?? "",
    (answer_text) => onSave({ answer_text }),
    () => toast.error(NOT_SAVED_TEXT),
  );
  useTellUnsaved(unsaved);
  const tellNumber = useContext(Unsaved);
  const [selected, choose] = useSavedChoice<string[]>(
    (existing?.selected_options as string[]) ?? [],
    (selected_options) => onSave({ selected_options }),
    choiceNotSaved,
  );
  const [rating, rate] = useSavedChoice<number | null>(
    existing?.rating_value ?? null,
    (rating_value) => onSave({ rating_value }),
    choiceNotSaved,
  );
  const [mediaUrl, putMedia] = useSavedChoice<string | null>(
    existing?.media_url ?? null,
    (media_url) => onSave({ media_url }),
    choiceNotSaved,
  );
  const options = (question.options as string[]) ?? [];
  const isMedia = question.question_type === "audio" || question.question_type === "video" || question.question_type === "photo";

  return (
    <div className="space-y-2 rounded-md border p-3">
      <Label className="text-sm">{question.question_text}</Label>

      {question.question_type === "number" && (
        <NumberAnswerEditor
          question={question}
          existing={existing}
          onSave={onSave}
          onUnsaved={tellNumber}
          bare
        />
      )}

      {question.question_type === "open" && (
        <Textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={2}
          onBlur={leave}
        />
      )}

      {question.question_type === "single_choice" && (
        <RadioGroup
          value={selected[0] ?? ""}
          onValueChange={(v) => choose([v])}
        >
          {options.map((opt) => (
            <div key={opt} className="flex items-center gap-2">
              <RadioGroupItem value={opt} id={`edit-${question.id}-${opt}`} />
              <Label htmlFor={`edit-${question.id}-${opt}`} className="font-normal text-sm">
                {opt}
              </Label>
            </div>
          ))}
        </RadioGroup>
      )}

      {question.question_type === "multiple_choice" && (
        <div className="space-y-2">
          {options.map((opt) => {
            const checked = selected.includes(opt);
            return (
              <div key={opt} className="flex items-center gap-2">
                <Checkbox
                  checked={checked}
                  onCheckedChange={(c) => {
                    const next = c
                      ? [...selected, opt]
                      : selected.filter((o) => o !== opt);
                    choose(next);
                  }}
                  id={`edit-${question.id}-${opt}`}
                />
                <Label htmlFor={`edit-${question.id}-${opt}`} className="font-normal text-sm">
                  {opt}
                </Label>
              </div>
            );
          })}
        </div>
      )}

      {question.question_type === "rating" && (
        <div className="flex gap-1">
          {(() => {
            const min = question.rating_min ?? 1;
            const max = question.rating_max ?? 5;
            const buttons = [];
            for (let i = min; i <= max; i++) {
              buttons.push(
                <Button
                  key={i}
                  type="button"
                  variant={rating === i ? "default" : "outline"}
                  size="sm"
                  className="h-8 w-8"
                  onClick={() => rate(i)}
                >
                  {i}
                </Button>,
              );
            }
            return buttons;
          })()}
        </div>
      )}

      {isMedia && (
        <MediaCapture
          type={question.question_type as "audio" | "video" | "photo"}
          value={mediaUrl}
          onChange={putMedia}
          storagePath={storagePath}
        />
      )}
    </div>
  );
}

function InterviewAnswerEditor({
  index,
  answer,
  onSave,
}: {
  index: number;
  answer: any;
  onSave: (text: string) => Promise<void>;
}) {
  const { text, setText, leave, unsaved } = useSavedText(answer.answer_text ?? "", onSave, () =>
    toast.error(NOT_SAVED_TEXT),
  );
  useTellUnsaved(unsaved);
  const id = `interview-${answer.id}`;

  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{answer.template_questions?.question_text ?? `Question ${index + 1}`}</Label>
      <Textarea
        id={id}
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={2}
        onBlur={leave}
      />
    </div>
  );
}

function SusAnswerEditor({
  questionNumber,
  questionText,
  currentScore,
  onSave,
}: {
  questionNumber: number;
  questionText: string;
  currentScore: number | null;
  onSave: (score: number) => Promise<void>;
}) {
  const [score, choose] = useSavedChoice(
    currentScore?.toString() ?? "",
    (value) => onSave(parseInt(value)),
    choiceNotSaved,
  );

  return (
    <div className="flex items-center gap-4">
      <p className="flex-1 text-sm">
        <span className="font-medium">{questionNumber}.</span> {questionText}
      </p>
      <Select
        value={score}
        onValueChange={choose}
      >
        <SelectTrigger className="w-20">
          <SelectValue placeholder="—" />
        </SelectTrigger>
        <SelectContent>
          {[1, 2, 3, 4, 5].map((n) => (
            <SelectItem key={n} value={n.toString()}>
              {n}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
