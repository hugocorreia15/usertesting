import { useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  SignedAudio,
  SignedVideo,
  SignedImage,
} from "@/components/media/signed-media";
import { AnswerCodeTags } from "@/components/coding/answer-code-tags";
import { SuggestCodes } from "@/components/coding/suggest-codes";
import type { CodeSuggestions } from "@/hooks/use-code-suggestions";
import { numberAnswerText, reportedQuestions } from "@/lib/answer-state";
import type {
  AnswerCode,
  TaskResultWithRelations,
  TemplateCode,
  TestSessionWithRelations,
} from "@/types";

/**
 * Everything the participant answered: each task's questions, during the task
 * and at the end, then the interview. Photos open in a viewer.
 */
export function AnswersTab({
  session,
  taskResults,
  codes,
  answerCodes,
  suggestions,
}: {
  session: TestSessionWithRelations;
  taskResults: TaskResultWithRelations[];
  codes: TemplateCode[] | undefined;
  answerCodes: AnswerCode[] | undefined;
  suggestions: CodeSuggestions;
}) {
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  return (
    <>
      <Card>
        <CardContent className="space-y-8">
          {suggestions.total > 0 && (
            <SuggestCodes
              sessionId={session.id}
              templateId={session.template_id}
              hasCodes={(codes ?? []).length > 0}
              suggestions={suggestions}
            />
          )}
          <section className="space-y-4">
            <h3 className="font-semibold">Task questions</h3>
            <TaskQuestions
              session={session}
              taskResults={taskResults}
              codes={codes}
              answerCodes={answerCodes}
              suggestions={suggestions}
              onOpenPhoto={setLightboxUrl}
            />
          </section>
          <section className="space-y-4">
            <h3 className="font-semibold">Interview</h3>
            <Interview session={session} codes={codes} answerCodes={answerCodes} suggestions={suggestions} />
          </section>
        </CardContent>
      </Card>

      <Dialog open={!!lightboxUrl} onOpenChange={(open) => !open && setLightboxUrl(null)}>
        <DialogContent
          className="max-w-4xl p-2 sm:p-4"
          aria-describedby={undefined}
        >
          <DialogHeader className="sr-only">
            <DialogTitle>Photo answer</DialogTitle>
          </DialogHeader>
          {lightboxUrl && (
            <SignedImage
              value={lightboxUrl}
              alt="Photo answer"
              className="max-h-[80vh] w-full rounded-md object-contain"
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

function TaskQuestions({
  session,
  taskResults,
  codes,
  answerCodes,
  suggestions,
  onOpenPhoto,
}: {
  session: TestSessionWithRelations;
  taskResults: TaskResultWithRelations[];
  codes: TemplateCode[] | undefined;
  answerCodes: AnswerCode[] | undefined;
  suggestions: CodeSuggestions;
  onOpenPhoto: (url: string) => void;
}) {
  // What each task reports, blanks and archived questions included.
  const reportedByTask = taskResults.map((tr) => ({ tr, rows: reportedQuestions(tr) }));

  return reportedByTask.every(({ rows }) => rows.length === 0) ? (
    <p className="text-muted-foreground">No question answers recorded yet.</p>
  ) : (
    <div className="space-y-6">
      {reportedByTask
        .filter(({ rows }) => rows.length > 0)
        .map(({ tr, rows }) => {
          const during = rows.filter((r) => r.question.answer_timing === "during");
          const atEnd = rows.filter((r) => r.question.answer_timing !== "during");
          return (
          <div key={tr.id} className="space-y-2">
            <p className="text-sm font-semibold">
              {tr.template_tasks.name}
            </p>
            {during.length > 0 && (
              <div className="space-y-1">
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  During the task
                </p>
                <ul className="rounded-md border p-3 text-sm">
                  {during.map(({ question: q, answer }) => (
                    <li key={q.id}>
                      {q.question_text}:{" "}
                      <span className="font-medium">{numberAnswerText(answer)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {during.length > 0 && atEnd.length > 0 && (
              <p className="pt-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                At the end
              </p>
            )}
            {atEnd
              .map(({ question: q, answer }) => {
                if (!answer) return null;
                return (
                  <div
                    key={q.id}
                    className="rounded-md border p-3"
                  >
                    <p className="text-sm font-medium">
                      {q.question_text}
                    </p>
                    <div className="mt-1 text-sm text-muted-foreground">
                      {q.question_type === "open" &&
                        (answer.answer_text || "No answer")}
                      {q.question_type === "number" &&
                        numberAnswerText(answer)}
                      {(q.question_type === "single_choice" ||
                        q.question_type === "multiple_choice") &&
                        ((answer.selected_options as string[]) ?? []).join(
                          ", ",
                        )}
                      {q.question_type === "rating" &&
                        (answer.rating_value != null
                          ? `${answer.rating_value} / ${q.rating_max ?? 5}`
                          : "No rating")}
                      {q.question_type === "audio" &&
                        (answer.media_url ? (
                          <SignedAudio value={answer.media_url} className="mt-1 h-10 w-full" />
                        ) : (
                          "No audio recorded"
                        ))}
                      {q.question_type === "video" &&
                        (answer.media_url ? (
                          <SignedVideo value={answer.media_url} className="mt-1 w-full max-h-48 rounded-md bg-black" />
                        ) : (
                          "No video recorded"
                        ))}
                      {q.question_type === "photo" &&
                        (answer.media_url ? (
                          <button
                            type="button"
                            onClick={() => onOpenPhoto(answer.media_url!)}
                            className="mt-1 block w-full overflow-hidden rounded-md transition-opacity hover:opacity-90 focus:outline-none focus:ring-2 focus:ring-primary"
                            aria-label="Open photo"
                          >
                            <SignedImage
                              value={answer.media_url}
                              alt="Captured"
                              className="w-full max-h-48 object-cover cursor-zoom-in"
                            />
                          </button>
                        ) : (
                          "No photo captured"
                        ))}
                    </div>
                    {q.question_type === "open" && (
                      <AnswerCodeTags
                        templateId={session.template_id}
                        sessionId={session.id}
                        codes={codes ?? []}
                        answerCodes={answerCodes ?? []}
                        answerRef={{
                          task_question_answer_id: answer.id,
                        }}
                        proposals={suggestions.proposalsFor(answer.id)}
                        onDecided={(codeId) => suggestions.drop(answer.id, codeId)}
                      />
                    )}
                  </div>
                );
              })}
          </div>
          );
        })}
    </div>
  );
}

/** The interview answers, in order, with their coding tags. */
function Interview({
  session,
  codes,
  answerCodes,
  suggestions,
}: {
  session: TestSessionWithRelations;
  codes: TemplateCode[] | undefined;
  answerCodes: AnswerCode[] | undefined;
  suggestions: CodeSuggestions;
}) {
  return session.interview_answers.length === 0 ? (
    <p className="text-muted-foreground">No interview questions.</p>
  ) : (
    <div className="space-y-4">
      {session.interview_answers.map((a, i) => (
        <div key={a.id}>
          <p className="text-sm font-medium">
            {a.template_questions?.question_text ?? `Question ${i + 1}`}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {a.answer_text || "No answer recorded"}
          </p>
          {a.answer_text && (
            <AnswerCodeTags
              templateId={session.template_id}
              sessionId={session.id}
              codes={codes ?? []}
              answerCodes={answerCodes ?? []}
              answerRef={{ interview_answer_id: a.id }}
              proposals={suggestions.proposalsFor(a.id)}
              onDecided={(codeId) => suggestions.drop(a.id, codeId)}
            />
          )}
        </div>
      ))}
    </div>
  );
}
