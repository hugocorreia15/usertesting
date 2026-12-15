import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { answerState, numberAnswerText } from "@/lib/answer-state";
import type { TaskQuestion, TaskQuestionAnswer } from "@/types";

interface DuringAnswersPanelProps {
  /** The current task's during-task fields, in order. */
  questions: TaskQuestion[];
  /** undefined until a read has succeeded: unknown is not blank. */
  answers: TaskQuestionAnswer[] | undefined;
  /** The latest read failed. The last answers, if any, stay on screen. */
  failed?: boolean;
  /** The participant still has the previous task's form open. */
  notOnScreen: boolean;
}

/**
 * The numbers the participant is entering, for a glance while watching them.
 * No live region: values change every few seconds and would drown out the
 * evaluator's own screen reader.
 */
export function DuringAnswersPanel({ questions, answers, failed = false, notOnScreen }: DuringAnswersPanelProps) {
  const byQuestion = new Map((answers ?? []).map((a) => [a.question_id, a]));
  const given = questions.filter((q) => answerState(byQuestion.get(q.id)) !== "blank").length;

  return (
    <Card className="bg-transparent backdrop-blur-md">
      <CardHeader className="pb-2">
        <div className="flex items-baseline justify-between gap-2">
          <CardTitle className="text-sm">Answers during the task</CardTitle>
          {!notOnScreen && answers && (
            <span className="text-xs text-muted-foreground">
              {given} of {questions.length}
            </span>
          )}
        </div>
      </CardHeader>
      <CardContent>
        {notOnScreen ? (
          <p className="text-sm text-muted-foreground">Not on the participant's screen yet</p>
        ) : !answers ? (
          <p className="text-sm text-muted-foreground">
            {failed ? "Could not load the answers" : "Loading answers"}
          </p>
        ) : (
          // Cut in the middle of a row, so a longer list is seen to continue.
          <ul className="max-h-[12.75rem] space-y-1 overflow-y-auto text-sm">
            {questions.map((q) => {
              const answer = byQuestion.get(q.id);
              const blank = answerState(answer) === "blank";
              return (
                <li key={q.id} className="flex items-baseline justify-between gap-3">
                  <span className="truncate text-muted-foreground" title={q.question_text}>{q.question_text}</span>
                  {blank ? (
                    <span className="font-medium">
                      <span aria-hidden="true">—</span>
                      <span className="sr-only">Blank</span>
                    </span>
                  ) : (
                    <span className="shrink-0 font-medium tabular-nums">{numberAnswerText(answer)}</span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
