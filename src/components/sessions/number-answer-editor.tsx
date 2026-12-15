import { useRef, useState } from "react";
import { toast } from "sonner";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NUMBER_HINT, parseTypedNumber, planCorrection, type NumberAnswerColumns } from "@/lib/number-answer";
import type { TaskQuestion, TaskQuestionAnswer } from "@/types";

/**
 * One number field on the edit page: the text, and for a during-task field
 * "Didn't catch it".
 *
 * Saves on blur, and at once when the checkbox changes, with corrected_at.
 * Text is checked on the spot, so the message always describes what is in the
 * field now, and only readable values are queued. Saves of one field run one
 * after the other, so typing a number and then ticking the box ends with the
 * box, in the database too. What counts as saved is only what the database
 * accepted: a failed save keeps what was typed and the next blur, of the
 * input or of the box, tries again. Ticking clears the text but remembers it,
 * so unticking restores the participant's number and saves that.
 */
export function NumberAnswerEditor({
  question,
  existing,
  allowNotUnderstood = false,
  bare = false,
  onSave,
}: {
  question: TaskQuestion;
  existing?: TaskQuestionAnswer;
  allowNotUnderstood?: boolean;
  /** Without its own frame and label, inside another question's editor. */
  bare?: boolean;
  onSave: (data: NumberAnswerColumns & { corrected_at: string }) => Promise<void>;
}) {
  const [text, setText] = useState(existing?.answer_text ?? "");
  const [missed, setMissed] = useState(!!existing?.not_understood);
  const [rejected, setRejected] = useState(false);
  const beforeTick = useRef("");
  const saved = useRef<{ answer_text?: string | null; number_value?: number | null; not_understood?: boolean } | undefined>(
    existing,
  );
  const queue = useRef<Promise<void>>(Promise.resolve());

  const enqueue = (nextText: string, nextMissed: boolean) => {
    // Compared when it is this save's turn, against what the one before left.
    const run = async () => {
      const plan = planCorrection(saved.current, nextText, nextMissed);
      if (plan.action !== "save") return;
      try {
        await onSave({ ...plan.columns, corrected_at: new Date().toISOString() });
        saved.current = plan.columns;
        toast.success("Answer saved");
      } catch {
        toast.error("The correction was not saved. Try again.");
      }
    };
    queue.current = queue.current.then(run);
  };

  /** Checks the text now. Only a readable value, or none, goes to the queue. */
  const submit = (nextText: string, nextMissed: boolean) => {
    const unreadable = !nextMissed && nextText.trim() !== "" && !parseTypedNumber(nextText);
    setRejected(unreadable);
    if (!unreadable) enqueue(nextText, nextMissed);
  };

  const hintId = `${question.id}-edit-hint`;
  const field = (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Input
          id={`${question.id}-edit-number`}
          inputMode="decimal"
          placeholder="Number"
          className="w-36"
          value={text}
          aria-label={bare ? question.question_text : undefined}
          aria-invalid={rejected || undefined}
          aria-describedby={rejected ? hintId : undefined}
          onChange={(e) => {
            setText(e.target.value);
            setMissed(false);
            setRejected(false);
          }}
          onBlur={() => submit(text, missed)}
        />
        {allowNotUnderstood && (
          <div className="flex items-center gap-2">
            <Checkbox
              id={`${question.id}-edit-missed`}
              aria-label={`Didn't catch it: ${question.question_text}`}
              checked={missed}
              onCheckedChange={(c) => {
                if (c === true) {
                  beforeTick.current = text;
                  setMissed(true);
                  setText("");
                  setRejected(false);
                  submit("", true);
                } else {
                  setMissed(false);
                  setText(beforeTick.current);
                  submit(beforeTick.current, false);
                }
              }}
              onBlur={() => submit(text, missed)}
            />
            <Label htmlFor={`${question.id}-edit-missed`} className="font-normal text-sm">
              Didn't catch it
            </Label>
          </div>
        )}
      </div>
      {rejected && (
        <p id={hintId} role="alert" className="text-xs text-destructive">
          Not saved. {NUMBER_HINT}
        </p>
      )}
    </div>
  );

  if (bare) return field;
  return (
    <div className="space-y-2 rounded-md border p-3">
      <Label htmlFor={`${question.id}-edit-number`} className="text-sm">
        {question.question_text}
      </Label>
      {field}
    </div>
  );
}
