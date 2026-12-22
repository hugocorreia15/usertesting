import { useId, useState, type ComponentProps } from "react";
import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  answersOf,
  capFromText,
  goneAnswers,
  limitError,
  screeningCandidates,
  screeningProblems,
  type ScreeningDraft,
  type ScreeningQuestionDraft,
} from "@/lib/screening";
import { cn } from "@/lib/utils";
import type { TemplateParticipantField } from "@/types/database";

/** The ring of the buttons, in place of the faint one of boxes and checkboxes. */
const FOCUS =
  "outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

/**
 * A box for a number of people, empty for no limit. It keeps what was typed
 * and reports it as a cap, which limitError refuses when it is no limit.
 */
export function LimitInput({
  cap,
  onCap,
  className,
  ...props
}: Omit<ComponentProps<"input">, "value"> & {
  cap: number | null;
  onCap: (cap: number | null) => void;
}) {
  const [text, setText] = useState(cap === null ? "" : String(cap));
  return (
    <Input
      {...props}
      type="number"
      min={1}
      step={1}
      inputMode="numeric"
      placeholder="No limit"
      // An invalid box keeps the full ring, not the faint red one.
      className={cn(FOCUS, "aria-invalid:focus-visible:ring-ring", className)}
      value={text}
      // Not onChange, which is silent while a number box cannot parse its text.
      onInput={(e) => {
        const box = e.currentTarget;
        setText(box.value);
        // Such text reads as "", which would pass for no limit.
        onCap(box.validity.badInput ? 0 : capFromText(box.value));
      }}
    />
  );
}

export function ScreeningEditor({
  fields,
  value,
  onChange,
}: {
  fields: TemplateParticipantField[];
  value: ScreeningDraft;
  onChange: (next: ScreeningDraft) => void;
}) {
  const candidates = screeningCandidates(fields);
  // Chosen before the template changed under this page.
  const orphans = value.filter((q) => !candidates.some((f) => f.id === q.fieldId));
  const without = (fieldId: string) => value.filter((q) => q.fieldId !== fieldId);

  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <h2 className="text-sm font-medium">Screening questions</h2>
        <p className="text-xs text-muted-foreground">
          Ask some of this template's Single Choice participant fields before anyone joins. People
          whose answer you don't accept, or whose group is full, are told politely before they give
          any personal details, and only a count of them is kept.{" "}
          <Link
            to="/help"
            hash="screening"
            className={cn("rounded-sm text-primary underline underline-offset-2", FOCUS)}
          >
            How screening works
          </Link>
        </p>
      </div>

      {candidates.length === 0 && (
        <p className="rounded-md border bg-muted/40 p-3 text-xs leading-relaxed">
          This template has no Single Choice participant fields. Add one in the template's Edit tab,
          under Participant Fields, to screen with it.
        </p>
      )}

      {candidates.map((field) => (
        <Question
          key={field.id}
          field={field}
          question={value.find((q) => q.fieldId === field.id)}
          onChange={(next) => {
            if (!next) onChange(without(field.id));
            else if (value.some((q) => q.fieldId === field.id)) {
              onChange(value.map((q) => (q.fieldId === field.id ? next : q)));
            } else onChange([...value, next]);
          }}
        />
      ))}

      {orphans.map((question) => (
        <div key={question.fieldId} className="flex flex-wrap items-center gap-2">
          <p className="text-sm text-destructive">
            {screeningProblems([question], fields).errors.join(" ")}
          </p>
          <Button variant="outline" size="sm" onClick={() => onChange(without(question.fieldId))}>
            Stop asking
          </Button>
        </div>
      ))}
    </div>
  );
}

function Question({
  field,
  question,
  onChange,
}: {
  field: TemplateParticipantField;
  question: ScreeningQuestionDraft | undefined;
  onChange: (next: ScreeningQuestionDraft | null) => void;
}) {
  const id = useId();
  const { errors, notes } = question
    ? screeningProblems([question], [field])
    : { errors: [], notes: [] };
  const errorId = (message: string) => `${id}-error-${errors.indexOf(message)}`;
  // A limit's message is described by its own box, the others by the question.
  const ofBoxes = Object.values(question?.accepted ?? {}).map(limitError);
  const ofQuestion = errors.filter((e) => !ofBoxes.includes(e)).map(errorId);

  return (
    <fieldset
      className="min-w-0 space-y-2 rounded-md border p-3"
      aria-describedby={ofQuestion.join(" ") || undefined}
    >
      <legend className="max-w-full px-1 text-sm font-medium break-words">{field.label}</legend>
      <label className="flex w-fit items-center gap-2 text-sm">
        <Checkbox
          className={FOCUS}
          checked={!!question}
          onCheckedChange={(checked) =>
            onChange(checked ? { fieldId: field.id, accepted: {} } : null)
          }
        />
        Ask before joining
      </label>

      {question &&
        answersOf(field).map((answer) => {
          const accepted = Object.prototype.hasOwnProperty.call(question.accepted, answer);
          const cap = accepted ? question.accepted[answer] : null;
          const error = limitError(cap);
          const set = (next: number | null) =>
            onChange({ ...question, accepted: { ...question.accepted, [answer]: next } });
          return (
            <div key={answer} className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t pt-2">
              <span className="min-w-0 flex-1 basis-32 text-sm break-words">{answer}</span>
              {/* Together, so that on a phone they wrap as a pair under the answer. */}
              <div className="flex items-center gap-4">
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox
                    className={FOCUS}
                    aria-label={`Accept ${answer}`}
                    checked={accepted}
                    onCheckedChange={(checked) => {
                      if (checked) return set(null);
                      const rest = { ...question.accepted };
                      delete rest[answer];
                      onChange({ ...question, accepted: rest });
                    }}
                  />
                  Accept
                </label>
                <LimitInput
                  // A new box once the answer is accepted or not, so no old text stays.
                  key={String(accepted)}
                  className="w-28"
                  aria-label={`Limit for ${answer}`}
                  aria-invalid={error ? true : undefined}
                  aria-describedby={error ? errorId(error) : undefined}
                  disabled={!accepted}
                  cap={cap}
                  onCap={set}
                />
              </div>
            </div>
          );
        })}

      {errors.map((message) => (
        <p key={message} id={errorId(message)} className="text-sm text-destructive">
          {message}
        </p>
      ))}
      {question &&
        goneAnswers(question, field).map((answer) => (
          <Button
            key={answer}
            variant="outline"
            size="sm"
            className="h-auto max-w-full py-1 break-words whitespace-normal"
            onClick={() => {
              const rest = { ...question.accepted };
              delete rest[answer];
              onChange({ ...question, accepted: rest });
            }}
          >
            Remove “{answer}”
          </Button>
        ))}
      {notes.map((note) => (
        <p key={note} className="text-xs text-muted-foreground">
          {note}
        </p>
      ))}
    </fieldset>
  );
}
