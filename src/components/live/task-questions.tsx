import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { MediaCapture } from "@/components/live/media-capture";
import { duringQuestions, afterQuestions } from "@/lib/answer-timing";
import { numberAnswerColumns, parseTypedNumber } from "@/lib/number-answer";
import type { TaskQuestion } from "@/types";

interface TaskQuestionsDialogProps {
  open: boolean;
  questions: TaskQuestion[];
  storagePath: string;
  /** What the answers belong to. A new task result starts the form afresh. */
  taskResultId: string;
  /** Answers are being saved: Continue waits, so a double click saves once. */
  saving?: boolean;
  onSubmit: (answers: TaskQuestionAnswerData[]) => void;
}

export interface TaskQuestionAnswerData {
  question_id: string;
  answer_text?: string | null;
  selected_options?: string[] | null;
  rating_value?: number | null;
  media_url?: string | null;
  number_value?: number | null;
  not_understood?: boolean;
}

const NUMBER_HINT = "Enter a number, such as 2, 1.5 or 1½";

/** Typed text that is neither empty nor a number. */
function badNumber(value: TaskQuestionAnswerData | undefined): boolean {
  const text = value?.answer_text?.trim();
  return !!text && !parseTypedNumber(text);
}

export function TaskQuestionsDialog(props: TaskQuestionsDialogProps) {
  // The form's state is built from the questions it first sees and the dialog
  // stays mounted between tasks, so each task result gets a fresh one.
  return <TaskQuestionsForm key={props.taskResultId} {...props} />;
}

function TaskQuestionsForm({
  open,
  questions,
  storagePath,
  saving = false,
  onSubmit,
}: TaskQuestionsDialogProps) {
  const during = duringQuestions(questions);
  const after = afterQuestions(questions);
  const [answers, setAnswers] = useState<Record<string, TaskQuestionAnswerData>>(() => {
    const init: Record<string, TaskQuestionAnswerData> = {};
    for (const q of [...during, ...after]) {
      init[q.id] = { question_id: q.id };
    }
    return init;
  });

  const updateAnswer = (id: string, data: Partial<TaskQuestionAnswerData>) => {
    setAnswers((prev) => ({
      ...prev,
      // A question added after the form was made has no entry yet.
      [id]: { ...prev[id], ...data, question_id: id },
    }));
  };

  const invalid = [...during, ...after].some(
    (q) => q.question_type === "number" && badNumber(answers[q.id]),
  );

  const handleSubmit = () => {
    const out: TaskQuestionAnswerData[] = [];
    // A blank during-task field is not an answer, and no times are recorded:
    // there is no participant device to time them.
    for (const q of during) {
      const a = answers[q.id] ?? { question_id: q.id };
      const columns = numberAnswerColumns(a.answer_text ?? "", !!a.not_understood);
      if (columns.not_understood || columns.number_value !== null) {
        out.push({ question_id: q.id, ...columns });
      }
    }
    for (const q of after) {
      const a = answers[q.id] ?? { question_id: q.id };
      if (q.question_type === "number") {
        out.push({ question_id: q.id, ...numberAnswerColumns(a.answer_text ?? "", false) });
      } else {
        out.push(a);
      }
    }
    onSubmit(out);
  };

  return (
    <Dialog open={open}>
      <DialogContent
        className="max-h-[80vh] overflow-y-auto sm:max-w-lg"
        onPointerDownOutside={(e) => e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>Task Questions</DialogTitle>
        </DialogHeader>
        <div className="space-y-5 py-2">
          {during.length > 0 && (
            <section className="space-y-4">
              <h3 className="text-sm font-semibold">During the task</h3>
              {during.map((q) => (
                <QuestionField
                  key={q.id}
                  question={q}
                  value={answers[q.id] ?? { question_id: q.id }}
                  storagePath={storagePath}
                  allowNotUnderstood
                  onChange={(data) => updateAnswer(q.id, data)}
                />
              ))}
            </section>
          )}
          {after.map((q) => (
            <QuestionField
              key={q.id}
              question={q}
              value={answers[q.id] ?? { question_id: q.id }}
              storagePath={storagePath}
              onChange={(data) => updateAnswer(q.id, data)}
            />
          ))}
        </div>
        <div className="flex justify-end pt-2">
          <Button onClick={handleSubmit} disabled={invalid || saving}>Continue</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function QuestionField({
  question,
  value,
  storagePath,
  allowNotUnderstood = false,
  onChange,
}: {
  question: TaskQuestion;
  value: TaskQuestionAnswerData;
  storagePath: string;
  allowNotUnderstood?: boolean;
  onChange: (data: Partial<TaskQuestionAnswerData>) => void;
}) {
  const options = (question.options as string[]) ?? [];
  const isMedia = question.question_type === "audio" || question.question_type === "video" || question.question_type === "photo";

  return (
    <div className="space-y-2">
      <Label
        htmlFor={question.question_type === "number" ? `${question.id}-number` : undefined}
        className="text-sm font-medium"
      >
        {question.question_text}
      </Label>

      {question.question_type === "number" && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <Input
              id={`${question.id}-number`}
              inputMode="decimal"
              placeholder="Number"
              className="w-36"
              value={value.answer_text ?? ""}
              aria-invalid={badNumber(value) || undefined}
              aria-describedby={badNumber(value) ? `${question.id}-hint` : undefined}
              onChange={(e) => onChange({ answer_text: e.target.value, not_understood: false })}
            />
            {allowNotUnderstood && (
              <div className="flex items-center gap-2">
                <Checkbox
                  id={`${question.id}-missed`}
                  checked={!!value.not_understood}
                  onCheckedChange={(c) =>
                    onChange(
                      c
                        ? { not_understood: true, answer_text: null }
                        : { not_understood: false },
                    )
                  }
                />
                <Label htmlFor={`${question.id}-missed`} className="font-normal">
                  Didn't catch it
                </Label>
              </div>
            )}
          </div>
          {badNumber(value) && (
            <p id={`${question.id}-hint`} className="text-xs text-destructive">
              {NUMBER_HINT}
            </p>
          )}
        </div>
      )}

      {question.question_type === "open" && (
        <Textarea
          placeholder="Your answer..."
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
              <RadioGroupItem value={opt} id={`${question.id}-${opt}`} />
              <Label htmlFor={`${question.id}-${opt}`} className="font-normal">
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
                  id={`${question.id}-${opt}`}
                />
                <Label htmlFor={`${question.id}-${opt}`} className="font-normal">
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
                  variant={value.rating_value === i ? "default" : "outline"}
                  size="sm"
                  className="h-11 w-11"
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

      {isMedia && (
        <MediaCapture
          type={question.question_type as "audio" | "video" | "photo"}
          value={value.media_url ?? null}
          onChange={(url) => onChange({ media_url: url })}
          storagePath={`${storagePath}/${question.id}`}
        />
      )}
    </div>
  );
}
