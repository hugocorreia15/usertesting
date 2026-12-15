import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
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
  useOpenSession,
  useUpdateTaskResult,
  useUpdateInterviewAnswer,
  useUpdateSession,
  useUpsertSusAnswer,
  useUpsertTaskQuestionAnswer,
} from "@/hooks/use-sessions";
import { useFollowed } from "@/hooks/use-followed";
import { COMPLETION_STATUS, SEQ_SCALE } from "@/lib/constants";
import { SUS_QUESTIONS } from "@/lib/sus";
import { fieldsToCorrect } from "@/lib/answer-state";
import { NumberAnswerEditor } from "@/components/sessions/number-answer-editor";
import { toast } from "sonner";
import { ChevronDown, ChevronRight, Save } from "lucide-react";
import { MediaCapture } from "@/components/live/media-capture";
import type { TaskQuestion, TaskQuestionAnswer } from "@/types";

export const Route = createFileRoute("/sessions/$sessionId/edit")({
  component: SessionEditPage,
});

function SessionEditPage() {
  const { sessionId } = Route.useParams();
  const { data: session, isLoading } = useOpenSession(sessionId);
  const updateTaskResult = useUpdateTaskResult();
  const updateInterviewAnswer = useUpdateInterviewAnswer();
  const updateSession = useUpdateSession();
  const upsertSusAnswer = useUpsertSusAnswer();
  const upsertTaskQuestionAnswer = useUpsertTaskQuestionAnswer();

  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState(false);

  if (isLoading) return <p className="p-6 text-muted-foreground">Loading...</p>;
  if (!session) return <p className="p-6 text-muted-foreground">Session not found.</p>;

  const taskResults = session.task_results?.sort(
    (a, b) => a.sort_order - b.sort_order,
  ) ?? [];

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
      throw error;
    }
  };

  const handleComplete = async () => {
    setSaving(true);
    try {
      await updateSession.mutateAsync({
        id: sessionId,
        status: "completed",
        completed_at: new Date().toISOString(),
      });
      toast.success("Session marked as completed");
    } catch {
      toast.error("Failed to update session");
    } finally {
      setSaving(false);
    }
  };

  return (
    <PageWrapper help="sessions"
      title="Edit Session Data"
      description={`${session.templates.name} — ${session.participants.name}`}
      actions={
        <Button onClick={handleComplete} disabled={saving}>
          <Save className="mr-2 h-4 w-4" />
          Mark Completed
        </Button>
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
        <Card className="bg-transparent backdrop-blur-md">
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

      <Card className="bg-transparent backdrop-blur-md">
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
    </PageWrapper>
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
  const status = useFollowed<string>(taskResult.completion_status || "");
  const time = useFollowed<string>(taskResult.time_seconds?.toString() ?? "");
  const actions = useFollowed<string>(taskResult.action_count?.toString() ?? "");
  const seq = useFollowed<string>(taskResult.seq_rating?.toString() ?? "");
  const notes = useFollowed<string>(taskResult.notes ?? "");

  // One write for the five of them, with what each holds once it is left: one
  // that was put back as it was sends what is stored now.
  const saveTask = () => {
    const timeText = time.leave().value;
    const actionsText = actions.leave().value;
    const seqText = seq.leave().value;
    const sending = onSave({
      completion_status: status.leave().value || null,
      time_seconds: timeText ? parseFloat(timeText) : null,
      action_count: actionsText ? parseInt(actionsText) : null,
      seq_rating: seqText ? parseInt(seqText) : null,
      notes: notes.leave().value || null,
    });
    sending.catch(() => {}); // The page has told.
    for (const field of [status, time, actions, seq, notes]) {
      field.save(() => sending)?.catch(() => {});
    }
  };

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
    <Card className="bg-transparent backdrop-blur-md">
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
        {status.value && (
          <span className="ml-auto text-sm capitalize text-muted-foreground">
            {status.value}
          </span>
        )}
      </div>
      {expanded && (
        <CardContent className="space-y-4 border-t pt-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-2">
              <Label>Status</Label>
              <Select
                value={status.value}
                onValueChange={(v) => {
                  status.change(v);
                  status.leave();
                }}
              >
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
                value={time.value}
                onChange={(e) => time.change(e.target.value)}
                onBlur={time.leave}
              />
            </div>
            <div className="space-y-2">
              <Label>Actions</Label>
              <Input
                type="number"
                value={actions.value}
                onChange={(e) => actions.change(e.target.value)}
                onBlur={actions.leave}
              />
            </div>
            <div className="space-y-2">
              <Label>SEQ (1-7)</Label>
              <Select
                value={seq.value}
                onValueChange={(v) => {
                  seq.change(v);
                  seq.leave();
                }}
              >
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
              value={notes.value}
              onChange={(e) => notes.change(e.target.value)}
              onBlur={notes.leave}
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
            <Button size="sm" onClick={saveTask}>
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
  const text = useFollowed(existing?.answer_text ?? "");
  const selected = useFollowed<string[]>((existing?.selected_options as string[]) ?? []);
  const rating = useFollowed<number | null>(existing?.rating_value ?? null);
  const mediaUrl = useFollowed<string | null>(existing?.media_url ?? null);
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
          bare
        />
      )}

      {question.question_type === "open" && (
        <Textarea
          value={text.value}
          onChange={(e) => text.change(e.target.value)}
          rows={2}
          onBlur={() => void text.save((v) => onSave({ answer_text: v }))}
        />
      )}

      {question.question_type === "single_choice" && (
        <RadioGroup
          value={selected.value[0] ?? ""}
          onValueChange={(v) => {
            selected.change([v]);
            void selected.save((options) => onSave({ selected_options: options }));
          }}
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
            const checked = selected.value.includes(opt);
            return (
              <div key={opt} className="flex items-center gap-2">
                <Checkbox
                  checked={checked}
                  onCheckedChange={(c) => {
                    const next = c
                      ? [...selected.value, opt]
                      : selected.value.filter((o) => o !== opt);
                    selected.change(next);
                    void selected.save((options) => onSave({ selected_options: options }));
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
                  variant={rating.value === i ? "default" : "outline"}
                  size="sm"
                  className="h-8 w-8"
                  onClick={() => {
                    rating.change(i);
                    void rating.save((v) => onSave({ rating_value: v }));
                  }}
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
          value={mediaUrl.value}
          onChange={(url) => {
            mediaUrl.change(url);
            void mediaUrl.save((v) => onSave({ media_url: v }));
          }}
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
  const text = useFollowed<string>(answer.answer_text ?? "");

  return (
    <div className="space-y-2">
      <Label>Question {index + 1}</Label>
      <Textarea
        value={text.value}
        onChange={(e) => text.change(e.target.value)}
        rows={2}
        onBlur={() => void text.save(onSave)}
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
  const score = useFollowed(currentScore?.toString() ?? "");

  return (
    <div className="flex items-center gap-4">
      <p className="flex-1 text-sm">
        <span className="font-medium">{questionNumber}.</span> {questionText}
      </p>
      <Select
        value={score.value}
        onValueChange={(val) => {
          score.change(val);
          void score.save((v) => onSave(parseInt(v)));
        }}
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
