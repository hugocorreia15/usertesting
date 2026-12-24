import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useFollowed } from "@/hooks/use-followed";
import {
  NUMBER_HINT,
  numberAnswerColumns,
  parseTypedNumber,
  planCorrection,
  type NumberAnswerColumns,
} from "@/lib/number-answer";
import type { TaskQuestion, TaskQuestionAnswer } from "@/types";

/** What the field holds: the text as typed, and its number if it can be read. */
const typed = (text: string, missed: boolean): NumberAnswerColumns => ({
  ...numberAnswerColumns(text, missed),
  answer_text: text,
});

const sameAnswer = (kept: NumberAnswerColumns, next: NumberAnswerColumns) =>
  planCorrection(kept, next.answer_text ?? "", next.not_understood).action === "none";

/**
 * One number field on the edit page: the text, and for a during-task field
 * "Didn't catch it".
 *
 * Saves on blur, and at once when the checkbox changes, with corrected_at.
 * Text is checked on the spot, so the message always describes what is in the
 * field now, and only readable values are queued. Saves run in order, so typing
 * a number and then ticking the box ends with the box. A failed save keeps what
 * was typed and the next blur, of the input or of the box, tries again. Ticking
 * clears the text but remembers it, so unticking restores the participant's
 * number and saves that.
 *
 * What counts as a change, and when an answer that arrives late is shown, is
 * decided in useFollowed.
 */
export function NumberAnswerEditor({
  question,
  existing,
  allowNotUnderstood = false,
  bare = false,
  onSave,
  onUnsaved,
}: {
  question: TaskQuestion;
  existing?: TaskQuestionAnswer;
  allowNotUnderstood?: boolean;
  /** Without its own frame and label, inside another question's editor. */
  bare?: boolean;
  onSave: (data: NumberAnswerColumns & { corrected_at: string }) => Promise<void>;
  /** Told, by a name of its own, whether the field holds a change that is not saved or on its way. */
  onUnsaved?: (part: string, unsaved: boolean) => void;
}) {
  const { value, change, leave, save } = useFollowed<NumberAnswerColumns>(
    {
      answer_text: existing?.answer_text ?? null,
      number_value: existing?.number_value ?? null,
      not_understood: !!existing?.not_understood,
    },
    sameAnswer,
  );
  const text = value.answer_text ?? "";
  const missed = value.not_understood;
  const [rejected, setRejected] = useState(false);
  /** Typed and not left yet, refused, or its save failed. */
  const [unsaved, setUnsaved] = useState(false);
  /** The latest save: an earlier one that fails after it says nothing of the field. */
  const latest = useRef(0);
  const part = `number-${useId()}`;
  useEffect(() => {
    onUnsaved?.(part, unsaved);
    return () => onUnsaved?.(part, false);
  }, [onUnsaved, part, unsaved]);
  const beforeTick = useRef({ text: "", typed: false });

  // Ticked over the stored value: unticking goes back to the one stored now.
  useLayoutEffect(() => {
    if (!beforeTick.current.typed && !existing?.not_understood) {
      beforeTick.current.text = existing?.answer_text ?? "";
    }
  }, [existing?.answer_text, existing?.not_understood]);

  /** Checks the text now. Only a readable value, or none, is saved. */
  const submit = () => {
    const { value: next, changed } = leave();
    setUnsaved(false);
    if (!changed) return;
    const nextText = next.answer_text ?? "";
    const unreadable = !next.not_understood && nextText.trim() !== "" && !parseTypedNumber(nextText);
    setRejected(unreadable);
    setUnsaved(unreadable);
    if (unreadable) return;
    const turn = ++latest.current;
    save(async () => {
      await onSave({
        ...numberAnswerColumns(nextText, next.not_understood),
        corrected_at: new Date().toISOString(),
      });
      toast.success("Answer saved");
    })?.catch(() => {
      if (turn === latest.current) setUnsaved(true);
      toast.error("The correction was not saved. Try again.");
    });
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
            change(typed(e.target.value, false));
            setRejected(false);
            setUnsaved(true);
          }}
          onBlur={submit}
        />
        {allowNotUnderstood && (
          <div className="flex items-center gap-2">
            <Checkbox
              id={`${question.id}-edit-missed`}
              aria-label={`Didn't catch it: ${question.question_text}`}
              checked={missed}
              onCheckedChange={(c) => {
                setRejected(false);
                if (c === true) {
                  const before = leave();
                  beforeTick.current = { text: before.value.answer_text ?? "", typed: before.changed };
                  change(typed("", true));
                } else {
                  change(typed(beforeTick.current.text, false));
                }
                submit();
              }}
              onBlur={submit}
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
